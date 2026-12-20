package com.matchajob.savedjob;

import com.matchajob.MatchaJobApplication;
import com.matchajob.common.time.VietnamDatePolicy;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * P8-19: Real PostgreSQL integration tests for Saved Jobs endpoints,
 * SQL syntax regression, idempotent/concurrent save, and account isolation.
 */
@SpringBootTest(classes = MatchaJobApplication.class)
@AutoConfigureMockMvc
@ActiveProfiles({"test", "ai-stub"})
@Tag("integration")
@DisplayName("P8-19 Saved Jobs PostgreSQL Integration Tests")
class SavedJobPostgresIT {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcClient jdbcClient;

    private record UserFixture(UUID userId, Authentication auth) {}

    private UserFixture createCandidateUser() {
        UUID userId = UUID.randomUUID();
        jdbcClient.sql("""
                INSERT INTO users (id, email, password_hash, full_name, role, status)
                VALUES (?, ?, 'hash', 'SavedJob Candidate', 'candidate', 'active')
                """)
                .params(userId, "sj_cand_" + userId + "@example.com")
                .update();

        Authentication auth = new UsernamePasswordAuthenticationToken(
                userId, null, List.of(new SimpleGrantedAuthority("ROLE_CANDIDATE")));
        return new UserFixture(userId, auth);
    }

    private UUID createEmployerAndCompany(String companyName) {
        UUID employerId = UUID.randomUUID();
        UUID companyId = UUID.randomUUID();

        jdbcClient.sql("""
                INSERT INTO users (id, email, password_hash, full_name, role, status)
                VALUES (?, ?, 'hash', 'SavedJob Employer', 'employer', 'active')
                """)
                .params(employerId, "sj_emp_" + employerId + "@example.com")
                .update();

        jdbcClient.sql("""
                INSERT INTO companies (id, owner_id, name)
                VALUES (?, ?, ?)
                """)
                .params(companyId, employerId, companyName)
                .update();

        return companyId;
    }

    private UUID createJob(UUID companyId, String title, String status, LocalDate deadline, Instant deletedAt) {
        UUID employerId = jdbcClient.sql("SELECT owner_id FROM companies WHERE id = ?")
                .param(companyId)
                .query(UUID.class)
                .single();
        UUID jobId = UUID.randomUUID();

        jdbcClient.sql("""
                INSERT INTO jobs (
                    id, company_id, created_by, title, work_type, salary_mode, description, requirements,
                    status, deadline, deleted_at, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, 'full_time', 'negotiable', 'Description', 'Requirements', ?, ?, ?, NOW(), NOW())
                """)
                .params(jobId, companyId, employerId, title, status, deadline,
                        deletedAt == null ? null : java.sql.Timestamp.from(deletedAt))
                .update();

        return jobId;
    }

    @Test
    @DisplayName("GET /ids, /count, /saved-jobs return 200, keep ordering, hide draft/pending/deleted, filter onlyOpen & keyword")
    void getIdsCountAndList_visibilityOrderingAndFilters() throws Exception {
        UserFixture cand = createCandidateUser();
        UUID companyId = createEmployerAndCompany("Matcha Co");

        LocalDate todayVn = VietnamDatePolicy.todayVn();
        UUID jobOlder = createJob(companyId, "Java Backend Engineer", "active", todayVn.plusDays(3), null);
        UUID jobNewer = createJob(companyId, "Spring Boot Developer", "active", todayVn, null);
        UUID jobExpired = createJob(companyId, "Legacy Java Dev", "active", todayVn.minusDays(1), null);
        UUID jobDraft = createJob(companyId, "Draft Job", "draft", todayVn.plusDays(5), null);
        UUID jobPending = createJob(companyId, "Pending Job", "pending", todayVn.plusDays(5), null);
        UUID jobDeleted = createJob(companyId, "Deleted Job", "active", todayVn.plusDays(5), Instant.now());

        Instant t1 = Instant.parse("2026-12-10T01:00:00Z");
        Instant t2 = Instant.parse("2026-12-10T02:00:00Z");
        Instant t3 = Instant.parse("2026-12-10T03:00:00Z");

        jdbcClient.sql("INSERT INTO saved_jobs (user_id, job_id, saved_at) VALUES (?, ?, ?)")
                .params(cand.userId(), jobOlder, java.sql.Timestamp.from(t1)).update();
        jdbcClient.sql("INSERT INTO saved_jobs (user_id, job_id, saved_at) VALUES (?, ?, ?)")
                .params(cand.userId(), jobExpired, java.sql.Timestamp.from(t2)).update();
        jdbcClient.sql("INSERT INTO saved_jobs (user_id, job_id, saved_at) VALUES (?, ?, ?)")
                .params(cand.userId(), jobNewer, java.sql.Timestamp.from(t3)).update();
        jdbcClient.sql("INSERT INTO saved_jobs (user_id, job_id, saved_at) VALUES (?, ?, ?)")
                .params(cand.userId(), jobDraft, java.sql.Timestamp.from(t3.plusSeconds(10))).update();
        jdbcClient.sql("INSERT INTO saved_jobs (user_id, job_id, saved_at) VALUES (?, ?, ?)")
                .params(cand.userId(), jobPending, java.sql.Timestamp.from(t3.plusSeconds(20))).update();
        jdbcClient.sql("INSERT INTO saved_jobs (user_id, job_id, saved_at) VALUES (?, ?, ?)")
                .params(cand.userId(), jobDeleted, java.sql.Timestamp.from(t3.plusSeconds(30))).update();

        // /ids ordered by saved_at DESC, job_id ASC; excludes draft/pending/deleted
        mockMvc.perform(get("/v1/saved-jobs/ids").with(authentication(cand.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.count").value(3))
                .andExpect(jsonPath("$.jobIds[0]").value(jobNewer.toString()))
                .andExpect(jsonPath("$.jobIds[1]").value(jobExpired.toString()))
                .andExpect(jsonPath("$.jobIds[2]").value(jobOlder.toString()));

        // /count matches visible jobs
        mockMvc.perform(get("/v1/saved-jobs/count").with(authentication(cand.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.count").value(3));

        // onlyOpen=true excludes expired job
        mockMvc.perform(get("/v1/saved-jobs")
                        .param("onlyOpen", "true")
                        .with(authentication(cand.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.content[0].jobId").value(jobNewer.toString()))
                .andExpect(jsonPath("$.content[1].jobId").value(jobOlder.toString()));

        // keyword filter
        mockMvc.perform(get("/v1/saved-jobs")
                        .param("onlyOpen", "true")
                        .param("keyword", "Spring Boot")
                        .with(authentication(cand.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].jobId").value(jobNewer.toString()));
    }

    @Test
    @DisplayName("Save via PUT/POST, sequential & concurrent duplicate save, idempotent DELETE, and status errors")
    void saveRemoveDuplicateAndConcurrency() throws Exception {
        UserFixture cand = createCandidateUser();
        UUID companyId = createEmployerAndCompany("Concurrency Co");
        LocalDate tomorrow = VietnamDatePolicy.todayVn().plusDays(1);

        UUID activeJob = createJob(companyId, "Active Job", "active", tomorrow, null);
        UUID closedJob = createJob(companyId, "Closed Job", "closed", tomorrow, null);
        UUID pausedJob = createJob(companyId, "Paused Job", "paused", tomorrow, null);
        UUID draftJob = createJob(companyId, "Draft Job", "draft", tomorrow, null);
        UUID pendingJob = createJob(companyId, "Pending Job", "pending", tomorrow, null);

        // Save via PUT
        MvcResult firstSave = mockMvc.perform(put("/v1/saved-jobs/{jobId}", activeJob)
                        .with(authentication(cand.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.saved").value(true))
                .andExpect(jsonPath("$.totalSaved").value(1))
                .andReturn();
        String savedAtFirst = jdbcClient.sql("SELECT saved_at FROM saved_jobs WHERE user_id = ? AND job_id = ?")
                .params(cand.userId(), activeJob)
                .query(Instant.class)
                .single()
                .toString();
        assertThat(firstSave.getResponse().getContentAsString()).contains(activeJob.toString());

        // Duplicate sequential save via POST keeps 1 row and original savedAt
        mockMvc.perform(post("/v1/saved-jobs/{jobId}", activeJob)
                        .with(authentication(cand.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.saved").value(true))
                .andExpect(jsonPath("$.totalSaved").value(1));

        Long rowCount = jdbcClient.sql("SELECT COUNT(*) FROM saved_jobs WHERE user_id = ? AND job_id = ?")
                .params(cand.userId(), activeJob).query(Long.class).single();
        String savedAtSecond = jdbcClient.sql("SELECT saved_at FROM saved_jobs WHERE user_id = ? AND job_id = ?")
                .params(cand.userId(), activeJob).query(Instant.class).single().toString();
        assertThat(rowCount).isEqualTo(1L);
        assertThat(savedAtSecond).isEqualTo(savedAtFirst);

        // Concurrent duplicate save (8 threads) -> all 200 OK, 1 row, no 25P02/500
        UUID concurrentJob = createJob(companyId, "Concurrent Job", "active", tomorrow, null);
        int threads = 8;
        ExecutorService executor = Executors.newFixedThreadPool(threads);
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Integer>> futures = new ArrayList<>();

        for (int i = 0; i < threads; i++) {
            futures.add(executor.submit(() -> {
                ready.countDown();
                start.await();
                return mockMvc.perform(put("/v1/saved-jobs/{jobId}", concurrentJob)
                                .with(authentication(cand.auth())))
                        .andReturn()
                        .getResponse()
                        .getStatus();
            }));
        }
        assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
        start.countDown();
        for (Future<Integer> future : futures) {
            assertThat(future.get(10, TimeUnit.SECONDS)).isEqualTo(200);
        }
        executor.shutdown();

        Long concurrentRows = jdbcClient.sql("SELECT COUNT(*) FROM saved_jobs WHERE user_id = ? AND job_id = ?")
                .params(cand.userId(), concurrentJob).query(Long.class).single();
        assertThat(concurrentRows).isEqualTo(1L);

        // DELETE twice is idempotent
        mockMvc.perform(delete("/v1/saved-jobs/{jobId}", activeJob)
                        .with(authentication(cand.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.saved").value(false))
                .andExpect(jsonPath("$.totalSaved").value(1));

        mockMvc.perform(delete("/v1/saved-jobs/{jobId}", activeJob)
                        .with(authentication(cand.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.saved").value(false))
                .andExpect(jsonPath("$.totalSaved").value(1));

        mockMvc.perform(delete("/v1/saved-jobs/{jobId}", concurrentJob)
                        .with(authentication(cand.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.saved").value(false))
                .andExpect(jsonPath("$.totalSaved").value(0));

        // Status errors
        mockMvc.perform(put("/v1/saved-jobs/{jobId}", closedJob).with(authentication(cand.auth())))
                .andExpect(status().isBadRequest());
        mockMvc.perform(put("/v1/saved-jobs/{jobId}", pausedJob).with(authentication(cand.auth())))
                .andExpect(status().isBadRequest());
        mockMvc.perform(put("/v1/saved-jobs/{jobId}", draftJob).with(authentication(cand.auth())))
                .andExpect(status().isNotFound());
        mockMvc.perform(put("/v1/saved-jobs/{jobId}", pendingJob).with(authentication(cand.auth())))
                .andExpect(status().isNotFound());
        mockMvc.perform(put("/v1/saved-jobs/{jobId}", UUID.randomUUID()).with(authentication(cand.auth())))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("Account isolation: Candidate A and B see and delete only their own saved jobs")
    void accountIsolation() throws Exception {
        UserFixture candA = createCandidateUser();
        UserFixture candB = createCandidateUser();
        UUID companyId = createEmployerAndCompany("Isolation Co");
        LocalDate tomorrow = VietnamDatePolicy.todayVn().plusDays(1);

        UUID job1 = createJob(companyId, "Job One", "active", tomorrow, null);
        UUID job2 = createJob(companyId, "Job Two", "active", tomorrow, null);

        mockMvc.perform(put("/v1/saved-jobs/{jobId}", job1).with(authentication(candA.auth())))
                .andExpect(status().isOk());
        mockMvc.perform(put("/v1/saved-jobs/{jobId}", job2).with(authentication(candA.auth())))
                .andExpect(status().isOk());
        mockMvc.perform(put("/v1/saved-jobs/{jobId}", job2).with(authentication(candB.auth())))
                .andExpect(status().isOk());

        mockMvc.perform(get("/v1/saved-jobs/count").with(authentication(candA.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.count").value(2));
        mockMvc.perform(get("/v1/saved-jobs/count").with(authentication(candB.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.count").value(1));

        // B removes job2 -> A's count and job2 row remain untouched
        mockMvc.perform(delete("/v1/saved-jobs/{jobId}", job2).with(authentication(candB.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalSaved").value(0));

        mockMvc.perform(get("/v1/saved-jobs/count").with(authentication(candA.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.count").value(2));
        mockMvc.perform(get("/v1/saved-jobs/ids").with(authentication(candA.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.count").value(2));
    }
}
