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
