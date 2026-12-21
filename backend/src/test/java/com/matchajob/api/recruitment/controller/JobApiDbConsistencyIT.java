package com.matchajob.api.recruitment.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.api.recruitment.util.ExperienceLabelNormalizer;
import com.matchajob.security.JwtTokenProvider;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class JobApiDbConsistencyIT {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcClient jdbcClient;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JwtTokenProvider jwtTokenProvider;

    @Test
    void listAndDetailMatchDatabase_companyNameAndVietnameseExperienceAndNoDraftLeak() throws Exception {
        // Query expected active non-expired jobs directly from DB
        List<Map<String, Object>> dbActiveJobs = jdbcClient.sql("""
                SELECT j.id, j.title, j.status, j.experience, c.name AS company_name
                FROM jobs j
                JOIN companies c ON c.id = j.company_id
                WHERE j.deleted_at IS NULL
                  AND LOWER(j.status) = 'active'
                  AND (j.deadline IS NULL OR j.deadline >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
                ORDER BY j.posted_at DESC NULLS LAST, j.id DESC
                """).query().listOfRows();

        assertThat(dbActiveJobs).isNotEmpty();

        // Traverse all pages with small page size (2) to verify multi-page pagination has zero duplicates & zero missing rows
        for (String sortBy : List.of("postedAt_desc", "salary_desc", "title_asc")) {
            Set<String> seenIds = new LinkedHashSet<>();
            int page = 0;
            boolean last = false;
            long reportedTotal = -1;

            while (!last) {
                MvcResult res = mockMvc.perform(get("/v1/jobs")
                                .param("sortBy", sortBy)
                                .param("page", String.valueOf(page))
                                .param("size", "2"))
                        .andExpect(status().isOk())
                        .andReturn();

                JsonNode root = objectMapper.readTree(res.getResponse().getContentAsString(StandardCharsets.UTF_8));
                if (reportedTotal < 0) {
                    reportedTotal = root.path("totalElements").asLong();
                } else {
                    assertThat(root.path("totalElements").asLong()).isEqualTo(reportedTotal);
                }

                for (JsonNode item : root.path("content")) {
                    String id = item.path("id").asText();
                    assertThat(seenIds.add(id))
                            .as("Duplicate job id %s on sortBy=%s page=%d", id, sortBy, page)
                            .isTrue();
                    assertThat(item.path("status").asText()).isEqualToIgnoringCase("active");
                    assertThat(item.path("companyName").asText()).isNotBlank();
                    String exp = item.path("experience").isNull() ? null : item.path("experience").asText();
                    if (exp != null) {
                        assertThat(exp).doesNotContainIgnoringCase("years");
                        assertThat(exp).doesNotContainIgnoringCase("No experience");
                    }
                }
                last = root.path("last").asBoolean();
                page++;
                assertThat(page).isLessThan(100);
            }

            assertThat(seenIds).hasSize((int) reportedTotal);
            assertThat(reportedTotal).isEqualTo(dbActiveJobs.size());
        }

        // Cross-check each active job detail against DB
        for (Map<String, Object> row : dbActiveJobs) {
            UUID jobId = (UUID) row.get("id");
            String expectedCompany = (String) row.get("company_name");
            String expectedExp = ExperienceLabelNormalizer.normalize((String) row.get("experience"));

            MvcResult detailRes = mockMvc.perform(get("/v1/jobs/{id}", jobId))
                    .andExpect(status().isOk())
                    .andReturn();
            JsonNode detail = objectMapper.readTree(detailRes.getResponse().getContentAsString(StandardCharsets.UTF_8));
            assertThat(detail.path("id").asText()).isEqualTo(jobId.toString());
            assertThat(detail.path("companyName").asText()).isEqualTo(expectedCompany);
            if (expectedExp != null) {
                assertThat(detail.path("experience").asText()).isEqualTo(expectedExp);
            }
        }
    }

    @Test
    void combinedFiltersMatchDatabaseExactly() throws Exception {
        // Pick a seeded active job with category, level, workType, location, salary, and skill
        Map<String, Object> sample = jdbcClient.sql("""
                SELECT j.id, j.title, j.category_id, j.level, j.work_type, j.location,
                       j.salary_min, j.salary_max, js.skill_id, c.name AS company_name
                FROM jobs j
                JOIN companies c ON c.id = j.company_id
                JOIN job_skills js ON js.job_id = j.id
                WHERE j.deleted_at IS NULL
                  AND LOWER(j.status) = 'active'
                  AND (j.deadline IS NULL OR j.deadline >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
                  AND j.category_id IS NOT NULL
                  AND j.level IS NOT NULL
                  AND j.salary_min IS NOT NULL
                  AND j.salary_max IS NOT NULL
                LIMIT 1
                """).query().singleRow();

        UUID expectedId = (UUID) sample.get("id");
        String keyword = ((String) sample.get("title")).split("\\s+")[0];

        MvcResult res = mockMvc.perform(get("/v1/jobs")
                        .param("keyword", keyword)
                        .param("categoryId", sample.get("category_id").toString())
                        .param("level", sample.get("level").toString())
                        .param("workType", sample.get("work_type").toString())
                        .param("location", sample.get("location").toString())
                        .param("salaryMin", sample.get("salary_min").toString())
                        .param("salaryMax", sample.get("salary_max").toString())
                        .param("skillIds", sample.get("skill_id").toString())
                        .param("sortBy", "salary_desc")
                        .param("page", "0")
                        .param("size", "20"))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode root = objectMapper.readTree(res.getResponse().getContentAsString(StandardCharsets.UTF_8));
        Set<String> returnedIds = new HashSet<>();
        for (JsonNode item : root.path("content")) {
            returnedIds.add(item.path("id").asText());
        }
        assertThat(returnedIds).contains(expectedId.toString());

        long expectedCount = jdbcClient.sql("""
                SELECT COUNT(*)::BIGINT
                FROM jobs j
                WHERE j.deleted_at IS NULL
                  AND LOWER(j.status) = 'active'
                  AND (j.deadline IS NULL OR j.deadline >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
                  AND (
                      LOWER(j.title) LIKE :kw
                      OR LOWER(j.location) LIKE :kw
                      OR EXISTS (
                          SELECT 1 FROM companies c
                          WHERE c.id = j.company_id AND c.deleted_at IS NULL AND LOWER(c.name) LIKE :kw
                      )
                  )
                  AND j.category_id = :categoryId
                  AND LOWER(j.level) = LOWER(:level)
                  AND LOWER(j.work_type) = LOWER(:workType)
                  AND LOWER(j.location) LIKE :loc
                  AND (j.salary_max >= :salaryMin OR j.salary_min >= :salaryMin)
                  AND j.salary_min <= :salaryMax
                  AND EXISTS (
                      SELECT 1 FROM job_skills js
                      WHERE js.job_id = j.id AND js.skill_id = :skillId
                  )
                """)
                .param("kw", "%" + keyword.toLowerCase() + "%")
                .param("categoryId", sample.get("category_id"))
                .param("level", sample.get("level").toString())
                .param("workType", sample.get("work_type").toString())
                .param("loc", "%" + sample.get("location").toString().toLowerCase() + "%")
                .param("salaryMin", sample.get("salary_min"))
                .param("salaryMax", sample.get("salary_max"))
                .param("skillId", sample.get("skill_id"))
                .query(Long.class)
                .single();
        assertThat(root.path("totalElements").asLong()).isEqualTo(expectedCount);
    }

    @Test
    void salaryDescSort_placesNullSalaryLastAcrossPagesWithIdTieBreak() throws Exception {
        UUID companyId = jdbcClient.sql("SELECT id FROM companies WHERE deleted_at IS NULL LIMIT 1")
                .query(UUID.class).single();
        UUID ownerId = jdbcClient.sql("SELECT owner_id FROM companies WHERE id = ?")
                .param(companyId).query(UUID.class).single();
        String marker = "saldesc-" + UUID.randomUUID().toString().substring(0, 8);
        LocalDate futureDeadline = LocalDate.now().plusDays(30);

        UUID highA = UUID.fromString("11111111-1111-1111-1111-111111111111");
        UUID highB = UUID.fromString("22222222-2222-2222-2222-222222222222");
        UUID lowId = UUID.fromString("33333333-3333-3333-3333-333333333333");
        UUID nullId = UUID.fromString("44444444-4444-4444-4444-444444444444");

        // Ensure deterministic order even if fixed UUIDs somehow existed (transaction rolls back after test)
        List<UUID> highSortedDesc = List.of(highA, highB).stream()
                .sorted(Comparator.reverseOrder())
                .toList();

        insertActiveJob(highA, companyId, ownerId, marker + " High A", marker + "-high-a", "range", 60_000_000L, 90_000_000L, futureDeadline);
        insertActiveJob(highB, companyId, ownerId, marker + " High B", marker + "-high-b", "range", 50_000_000L, 90_000_000L, futureDeadline);
        insertActiveJob(lowId, companyId, ownerId, marker + " Low", marker + "-low", "range", 15_000_000L, 30_000_000L, futureDeadline);
        insertActiveJob(nullId, companyId, ownerId, marker + " Negotiable", marker + "-null", "negotiable", null, null, futureDeadline);

        MvcResult page0Res = mockMvc.perform(get("/v1/jobs")
                        .param("keyword", marker)
                        .param("sortBy", "salary_desc")
                        .param("page", "0")
                        .param("size", "2"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode page0 = objectMapper.readTree(page0Res.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(page0.path("totalElements").asLong()).isEqualTo(4);
        assertThat(page0.path("last").asBoolean()).isFalse();
        List<String> page0Ids = new ArrayList<>();
        page0.path("content").forEach(n -> page0Ids.add(n.path("id").asText()));
        assertThat(page0Ids).containsExactly(
                highSortedDesc.get(0).toString(),
                highSortedDesc.get(1).toString()
        );

        MvcResult page1Res = mockMvc.perform(get("/v1/jobs")
                        .param("keyword", marker)
                        .param("sortBy", "salary_desc")
                        .param("page", "1")
                        .param("size", "2"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode page1 = objectMapper.readTree(page1Res.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(page1.path("totalElements").asLong()).isEqualTo(4);
        assertThat(page1.path("last").asBoolean()).isTrue();
        List<String> page1Ids = new ArrayList<>();
        page1.path("content").forEach(n -> page1Ids.add(n.path("id").asText()));
        assertThat(page1Ids).containsExactly(
                lowId.toString(),
                nullId.toString()
        );
    }

    @Test
    void keywordSearchByCompanyName_excludesSoftDeletedCompany() throws Exception {
        UUID ownerId = jdbcClient.sql("SELECT id FROM users LIMIT 1").query(UUID.class).single();
        UUID deletedCompanyId = UUID.randomUUID();
        UUID activeCompanyId = UUID.randomUUID();
        String marker = "cmpsoftdel-" + UUID.randomUUID().toString().substring(0, 8);
        LocalDate futureDeadline = LocalDate.now().plusDays(30);

        jdbcClient.sql("INSERT INTO companies (id, owner_id, name, deleted_at) VALUES (?, ?, ?, now())")
                .params(deletedCompanyId, ownerId, "Deleted " + marker)
                .update();
        jdbcClient.sql("INSERT INTO companies (id, owner_id, name) VALUES (?, ?, ?)")
                .params(activeCompanyId, ownerId, "Active " + marker)
                .update();

        UUID deletedCoJobId = UUID.randomUUID();
        UUID activeCoJobId = UUID.randomUUID();
        insertActiveJob(deletedCoJobId, deletedCompanyId, ownerId, "Backend Engineer", marker + "-del-job", "negotiable", null, null, futureDeadline);
        insertActiveJob(activeCoJobId, activeCompanyId, ownerId, "Backend Engineer", marker + "-act-job", "negotiable", null, null, futureDeadline);

        MvcResult res = mockMvc.perform(get("/v1/jobs")
                        .param("keyword", marker)
                        .param("page", "0")
                        .param("size", "10"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode root = objectMapper.readTree(res.getResponse().getContentAsString(StandardCharsets.UTF_8));
        List<String> ids = new ArrayList<>();
        root.path("content").forEach(n -> ids.add(n.path("id").asText()));
        assertThat(ids).containsExactly(activeCoJobId.toString());
    }

    private void insertActiveJob(UUID id, UUID companyId, UUID ownerId, String title, String slug,
                                 String salaryMode, Long salaryMin, Long salaryMax, LocalDate deadline) {
        jdbcClient.sql("""
                INSERT INTO jobs (
                    id, company_id, created_by, title, slug, work_type,
                    salary_mode, salary_min, salary_max, salary_currency,
                    status, applicant_count, view_count, created_at, updated_at, posted_at, deadline
                )
                VALUES (?, ?, ?, ?, ?, 'full_time', ?, ?, ?, 'VND', 'active', 0, 0, now(), now(), now(), ?)
                """)
                .params(id, companyId, ownerId, title, slug, salaryMode, salaryMin, salaryMax, deadline)
                .update();
    }

    @Test
    void draftJobAccessControl_blocksAnonymousAndNonOwner_allowsOwnerAndAdmin() throws Exception {
        Map<String, Object> draft = jdbcClient.sql("""
                SELECT j.id, c.owner_id, c.name AS company_name
                FROM jobs j
                JOIN companies c ON c.id = j.company_id
                WHERE j.deleted_at IS NULL
                  AND LOWER(j.status) = 'draft'
                LIMIT 1
                """).query().singleRow();

        UUID draftId = (UUID) draft.get("id");
        UUID ownerId = (UUID) draft.get("owner_id");
        String expectedCompany = (String) draft.get("company_name");

        // 1. Anonymous cannot view draft -> 401
        mockMvc.perform(get("/v1/jobs/{id}", draftId))
                .andExpect(status().isUnauthorized());

        // 2. Different employer / candidate (real DB users) cannot view draft -> 403
        UUID otherEmployerId = UUID.randomUUID();
        UUID candidateId = UUID.randomUUID();
        UUID adminId = UUID.randomUUID();
        jdbcClient.sql("INSERT INTO users (id, email, password_hash, full_name, role, status) VALUES (?, ?, 'hash', 'Other Employer', 'employer', 'active')")
                .params(otherEmployerId, "other-emp-" + otherEmployerId.toString().substring(0, 8) + "@matchajob.test").update();
        jdbcClient.sql("INSERT INTO users (id, email, password_hash, full_name, role, status) VALUES (?, ?, 'hash', 'Cand User', 'candidate', 'active')")
                .params(candidateId, "cand-" + candidateId.toString().substring(0, 8) + "@matchajob.test").update();
        jdbcClient.sql("INSERT INTO users (id, email, password_hash, full_name, role, status) VALUES (?, ?, 'hash', 'Admin User', 'admin', 'active')")
                .params(adminId, "admin-" + adminId.toString().substring(0, 8) + "@matchajob.test").update();

        String otherEmployerToken = jwtTokenProvider.generateToken(otherEmployerId, "other@matchajob.test", "EMPLOYER");
        mockMvc.perform(get("/v1/jobs/{id}", draftId)
                        .header("Authorization", "Bearer " + otherEmployerToken))
                .andExpect(status().isForbidden());

        String candidateToken = jwtTokenProvider.generateToken(candidateId, "cand@matchajob.test", "CANDIDATE");
        mockMvc.perform(get("/v1/jobs/{id}", draftId)
                        .header("Authorization", "Bearer " + candidateToken))
                .andExpect(status().isForbidden());

        // 3. Owner employer can view draft -> 200 with accurate companyName
        String ownerToken = jwtTokenProvider.generateToken(ownerId, "owner@matchajob.test", "EMPLOYER");
        MvcResult ownerRes = mockMvc.perform(get("/v1/jobs/{id}", draftId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode ownerDetail = objectMapper.readTree(ownerRes.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(ownerDetail.path("status").asText()).isEqualToIgnoringCase("draft");
        assertThat(ownerDetail.path("companyName").asText()).isEqualTo(expectedCompany);

        // 4. Admin can view draft -> 200
        String adminToken = jwtTokenProvider.generateToken(adminId, "admin@matchajob.test", "ADMIN");
        mockMvc.perform(get("/v1/jobs/{id}", draftId)
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk());
    }
}
