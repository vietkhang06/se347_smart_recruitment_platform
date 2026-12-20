package com.matchajob.matching;

import com.matchajob.MatchaJobApplication;
import com.matchajob.application.dto.ApplicationApplyRequest;
import com.matchajob.application.dto.ApplicationResponse;
import com.matchajob.application.dto.ApplicationStageUpdateRequest;
import com.matchajob.application.service.ApplicationService;
import com.matchajob.client.AiWorkerClient;
import com.matchajob.client.dto.MatchScoreRequest;
import com.matchajob.client.dto.MatchScoreResponse;
import com.matchajob.cv.TestPdf;
import com.matchajob.cv.controller.CvController;
import com.matchajob.cv.model.CvVersion;
import com.matchajob.cv.repository.CvVersionRepository;
import com.matchajob.matching.service.MatchingException;
import com.matchajob.matching.model.MatchResult;
import com.matchajob.matching.repository.MatchResultRepository;
import com.matchajob.matching.service.MatchingPersistenceService;
import com.matchajob.matching.service.MatchingScheduler;
import com.matchajob.matching.service.MatchingService;
import com.matchajob.processing.model.ProcessingJob;
import com.matchajob.processing.repository.ProcessingJobRepository;
import com.matchajob.processing.service.ProcessingJobService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.ResourceAccessException;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * P8-21: Real PostgreSQL integration tests for AI Worker outage/lease recovery,
 * max retries exhaustion, duplicate claim / stale lease protection,
 * CV download permissions, and concurrent stage transitions.
 */
@SpringBootTest(classes = MatchaJobApplication.class)
@AutoConfigureMockMvc
@ActiveProfiles({"test", "ai-stub"})
@Tag("integration")
@DisplayName("P8-21 Queue/Lease/Retry, CV Download Permissions & Stage Concurrency IT")
class QueueRetryAndConcurrencyP821IT {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ApplicationService applicationService;

    @Autowired
    private ProcessingJobService processingJobService;

    @Autowired
    private ProcessingJobRepository processingJobRepository;

    @Autowired
    private MatchingService matchingService;

    @Autowired
    private MatchingPersistenceService matchingPersistenceService;

    @Autowired
    private MatchResultRepository matchResultRepository;

    @Autowired
    private CvController cvController;

    @Autowired
    private CvVersionRepository cvVersionRepository;

    @Autowired
    private JdbcClient jdbcClient;

    @SpyBean
    private AiWorkerClient aiWorkerClient;

    private MatchingScheduler matchingScheduler;

    private final List<UUID> createdAdminIds = new ArrayList<>();

    @BeforeEach
    void setUp() {
        jdbcClient.sql("DELETE FROM processing_jobs WHERE job_type = 'APPLICATION_MATCHING'").update();
        matchingScheduler = new MatchingScheduler(processingJobService, matchingService);
        reset(aiWorkerClient);
    }

    @AfterEach
    void tearDownAdmins() {
        for (UUID adminId : createdAdminIds) {
            jdbcClient.sql("UPDATE users SET status = 'suspended', deleted_at = NOW() WHERE id = ?")
                    .param(adminId)
                    .update();
        }
        createdAdminIds.clear();
    }

    private record CandidateFixture(UUID userId, UUID candidateId, Authentication auth) {}
    private record EmployerFixture(UUID userId, UUID companyId, UUID jobId, Authentication auth) {}

    private CandidateFixture createCandidateFixture() {
        UUID userId = UUID.randomUUID();
        UUID candidateId = UUID.randomUUID();

        jdbcClient.sql("""
                INSERT INTO users (id, email, password_hash, full_name, role, status)
                VALUES (?, ?, 'hash', 'P821 Candidate', 'candidate', 'active')
                """)
                .params(userId, "p821_cand_" + userId + "@example.com")
                .update();

        jdbcClient.sql("""
                INSERT INTO candidate_profiles (id, user_id)
                VALUES (?, ?)
                """)
                .params(candidateId, userId)
                .update();

        Authentication auth = new UsernamePasswordAuthenticationToken(
                userId, null, List.of(new SimpleGrantedAuthority("ROLE_CANDIDATE")));
        return new CandidateFixture(userId, candidateId, auth);
    }

    private EmployerFixture createEmployerFixture(String companyName, String jobTitle) {
        UUID userId = UUID.randomUUID();
        UUID companyId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();

        jdbcClient.sql("""
                INSERT INTO users (id, email, password_hash, full_name, role, status)
                VALUES (?, ?, 'hash', 'P821 Employer', 'employer', 'active')
                """)
                .params(userId, "p821_emp_" + userId + "@example.com")
                .update();

        jdbcClient.sql("""
                INSERT INTO companies (id, owner_id, name)
                VALUES (?, ?, ?)
                """)
                .params(companyId, userId, companyName)
                .update();

        jdbcClient.sql("""
                INSERT INTO jobs (id, company_id, created_by, title, work_type, salary_mode, description, requirements, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'full_time', 'negotiable', 'Java Spring Boot backend role', 'Java, Spring Boot, PostgreSQL', 'active', NOW(), NOW())
                """)
                .params(jobId, companyId, userId, jobTitle)
                .update();

        Authentication auth = new UsernamePasswordAuthenticationToken(
                userId, null, List.of(new SimpleGrantedAuthority("ROLE_EMPLOYER")));
        return new EmployerFixture(userId, companyId, jobId, auth);
    }

    private Authentication createAdminAuth() {
        UUID adminId = UUID.randomUUID();
        jdbcClient.sql("""
                INSERT INTO users (id, email, password_hash, full_name, role, status)
                VALUES (?, ?, 'hash', 'P821 Admin', 'admin', 'active')
                """)
                .params(adminId, "p821_admin_" + adminId + "@example.com")
                .update();
        createdAdminIds.add(adminId);
        return new UsernamePasswordAuthenticationToken(
                adminId, null, List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
    }

    private CvVersion createReadyCv(CandidateFixture cand) {
        MockMultipartFile file = new MockMultipartFile(
                "file", "resume.pdf", "application/pdf", TestPdf.bytes());
        final UUID cvId;
        try {
            var response = cvController.uploadCv(cand.candidateId(), cand.auth(), file, true);
            cvId = response.getBody().cvVersionId();
        } catch (java.io.IOException e) {
            throw new java.io.UncheckedIOException(e);
        }
        CvVersion cv = cvVersionRepository.findById(cvId).orElseThrow();
        cv.setStatus("extracted");
        cv.setRawText("Java Spring Boot PostgreSQL 3 years");
        cv.setActive(true);
        return cvVersionRepository.saveAndFlush(cv);
    }

    private MatchScoreResponse sampleMatchScore(int score) {
        return MatchScoreResponse.builder()
                .overallScore(score)
                .skillsScore(score)
                .experienceScore(score)
                .breakdown(Map.of("skills", score))
                .rationale("Strong match")
                .build();
    }

    @Test
    @DisplayName("1. AI Worker outage -> lease recovery -> retry succeeds without altering stage, history, or CV snapshot")
    void workerOutageLeaseRecoveryAndRetrySuccess() {
        CandidateFixture cand = createCandidateFixture();
        EmployerFixture emp = createEmployerFixture("Recovery Co", "Java Dev");
        CvVersion cv = createReadyCv(cand);

        ApplicationResponse app = applicationService.applyForJob(
                cand.candidateId(),
                cand.userId(),
                ApplicationApplyRequest.builder().jobId(emp.jobId()).cvVersionId(cv.getId()).build());

        int historyCountBefore = jdbcClient.sql("SELECT COUNT(*) FROM application_status_histories WHERE application_id = ?")
                .param(app.getApplicationId()).query(Integer.class).single();
        UUID snapshotCvBefore = jdbcClient.sql("SELECT cv_version_id FROM application_cv_snapshots WHERE application_id = ?")
                .param(app.getApplicationId()).query(UUID.class).single();
        String stageBefore = jdbcClient.sql("SELECT stage FROM applications WHERE id = ?")
                .param(app.getApplicationId()).query(String.class).single();

        // Worker claims then crashes / lease expires
        ProcessingJob claimed = processingJobService.claimNextMatchingJob().orElseThrow();
        assertThat(claimed.getStatus()).isEqualTo("PROCESSING");
        assertThat(claimed.getAttemptCount()).isEqualTo(1);
        assertThat(claimed.getLeaseToken()).isNotBlank();

        jdbcClient.sql("""
                UPDATE processing_jobs
                SET lease_expires_at = NOW() - INTERVAL '5 minutes'
                WHERE id = ?
                """).param(claimed.getId()).update();

        int recovered = processingJobService.recoverExpiredMatchingLeases();
        assertThat(recovered).isEqualTo(1);

        ProcessingJob afterRecover = processingJobRepository.findById(claimed.getId()).orElseThrow();
        assertThat(afterRecover.getStatus()).isEqualTo("PENDING");
        assertThat(afterRecover.getLeaseToken()).isNull();
        assertThat(afterRecover.getLastError()).isNotBlank();

        // Restore AI Worker and poll
        doReturn(sampleMatchScore(89)).when(aiWorkerClient).calculateMatchScore(any(MatchScoreRequest.class));
        matchingScheduler.poll();

        ProcessingJob completed = processingJobRepository.findById(claimed.getId()).orElseThrow();
        assertThat(completed.getStatus()).isEqualTo("COMPLETED");

        Optional<MatchResult> resultOpt = matchResultRepository.findByApplicationId(app.getApplicationId());
        assertThat(resultOpt).isPresent();
        BigDecimal appScore = jdbcClient.sql("SELECT match_score FROM applications WHERE id = ?")
                .param(app.getApplicationId()).query(BigDecimal.class).single();
        assertThat(appScore).isEqualByComparingTo("89");

        // DB integrity after retry
        assertThat(jdbcClient.sql("SELECT stage FROM applications WHERE id = ?")
                .param(app.getApplicationId()).query(String.class).single()).isEqualTo(stageBefore);
        assertThat(jdbcClient.sql("SELECT COUNT(*) FROM application_status_histories WHERE application_id = ?")
                .param(app.getApplicationId()).query(Integer.class).single()).isEqualTo(historyCountBefore);
        assertThat(jdbcClient.sql("SELECT cv_version_id FROM application_cv_snapshots WHERE application_id = ?")
                .param(app.getApplicationId()).query(UUID.class).single()).isEqualTo(snapshotCvBefore);
    }

    @Test
    @DisplayName("2. Max attempts (3) exhausted -> FAILED, no lease, no fake match_results, 4th claim empty")
    void maxAttemptsExhaustedMarksFailed() {
        CandidateFixture cand = createCandidateFixture();
        EmployerFixture emp = createEmployerFixture("RetryFail Co", "Backend Dev");
        CvVersion cv = createReadyCv(cand);

        ApplicationResponse app = applicationService.applyForJob(
                cand.candidateId(),
                cand.userId(),
                ApplicationApplyRequest.builder().jobId(emp.jobId()).cvVersionId(cv.getId()).build());

        ProcessingJob job = processingJobRepository.findByIdempotencyKey("app_match_" + app.getApplicationId()).orElseThrow();
        doThrow(new HttpServerErrorException(HttpStatus.SERVICE_UNAVAILABLE, "AI Worker 503"))
                .when(aiWorkerClient).calculateMatchScore(any(MatchScoreRequest.class));

        for (int attempt = 1; attempt <= 3; attempt++) {
            matchingScheduler.poll();
            if (attempt < 3) {
                jdbcClient.sql("UPDATE processing_jobs SET retry_after = NOW() - INTERVAL '1 second' WHERE id = ?")
                        .param(job.getId()).update();
            }
        }

        ProcessingJob failed = processingJobRepository.findById(job.getId()).orElseThrow();
        assertThat(failed.getStatus()).isEqualTo("FAILED");
        assertThat(failed.getAttemptCount()).isEqualTo(3);
        assertThat(failed.getLeaseToken()).isNull();
        assertThat(failed.getLastError()).isNotBlank();

        assertThat(processingJobService.claimNextMatchingJob()).isEmpty();
        assertThat(matchResultRepository.findByApplicationId(app.getApplicationId())).isEmpty();
    }

    @Test
    @DisplayName("3. Concurrent claim allows only 1 worker; stale lease cannot overwrite newer worker result")
    void concurrentClaimAndStaleLeaseProtection() throws Exception {
        CandidateFixture cand = createCandidateFixture();
        EmployerFixture emp = createEmployerFixture("Lease Co", "Spring Dev");
        CvVersion cv = createReadyCv(cand);

        ApplicationResponse app = applicationService.applyForJob(
                cand.candidateId(),
                cand.userId(),
                ApplicationApplyRequest.builder().jobId(emp.jobId()).cvVersionId(cv.getId()).build());

        // Concurrent claim: 5 threads -> exactly 1 wins
        int threads = 5;
        ExecutorService executor = Executors.newFixedThreadPool(threads);
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Optional<ProcessingJob>>> futures = new ArrayList<>();

        for (int i = 0; i < threads; i++) {
            futures.add(executor.submit(() -> {
                ready.countDown();
                start.await();
                return processingJobService.claimNextMatchingJob();
            }));
        }
        assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
        start.countDown();

        List<ProcessingJob> claimedList = new ArrayList<>();
        for (Future<Optional<ProcessingJob>> f : futures) {
            f.get(10, TimeUnit.SECONDS).ifPresent(claimedList::add);
        }
        executor.shutdown();
        assertThat(claimedList).hasSize(1);

        // Stale lease test
        ProcessingJob lease1 = claimedList.get(0);
        jdbcClient.sql("UPDATE processing_jobs SET lease_expires_at = NOW() - INTERVAL '5 minutes' WHERE id = ?")
                .param(lease1.getId()).update();
        assertThat(processingJobService.recoverExpiredMatchingLeases()).isEqualTo(1);

        ProcessingJob lease2 = processingJobService.claimNextMatchingJob().orElseThrow();
        assertThat(lease2.getLeaseToken()).isNotEqualTo(lease1.getLeaseToken());

        // Worker 1 (stale) complete throws MATCHING_LEASE_LOST
        MatchResult staleResult = MatchResult.builder()
                .applicationId(app.getApplicationId())
                .cvVersionId(cv.getId())
                .jobId(emp.jobId())
                .overallScore((short) 10)
                .build();
        assertThatThrownBy(() -> matchingPersistenceService.complete(lease1, staleResult))
                .isInstanceOf(MatchingException.class)
                .hasMessageContaining("no longer owns");

        // Worker 1 (stale) fail is ignored
        matchingPersistenceService.fail(lease1, "stale error", true);
        ProcessingJob stillProcessing = processingJobRepository.findById(lease2.getId()).orElseThrow();
        assertThat(stillProcessing.getStatus()).isEqualTo("PROCESSING");
        assertThat(stillProcessing.getLeaseToken()).isEqualTo(lease2.getLeaseToken());

        // Worker 2 succeeds -> exactly 1 match_results row
        MatchResult validResult = MatchResult.builder()
                .applicationId(app.getApplicationId())
                .cvVersionId(cv.getId())
                .jobId(emp.jobId())
                .overallScore((short) 92)
                .breakdown("{\"skills\":92}")
                .build();
        matchingPersistenceService.complete(lease2, validResult);
        Optional<MatchResult> resultOpt = matchResultRepository.findByApplicationId(app.getApplicationId());
        assertThat(resultOpt).isPresent();
        assertThat(resultOpt.get().getOverallScore()).isEqualTo((short) 92);
    }

    @Test
    @DisplayName("4. CV download permissions: owner/employer/admin allowed (200); others 403; anonymous 401")
    void cvDownloadPermissions() throws Exception {
        CandidateFixture owner = createCandidateFixture();
        CandidateFixture otherCand = createCandidateFixture();
        EmployerFixture empWithApp = createEmployerFixture("Hiring Co", "Java Engineer");
        EmployerFixture empWithoutApp = createEmployerFixture("Other Co", "Other Role");
        Authentication adminAuth = createAdminAuth();

        CvVersion cv = createReadyCv(owner);
        applicationService.applyForJob(
                owner.candidateId(),
                owner.userId(),
                ApplicationApplyRequest.builder().jobId(empWithApp.jobId()).cvVersionId(cv.getId()).build());

        // Owner attachment & inline
        mockMvc.perform(get("/v1/candidates/{candidateId}/cv/{cvVersionId}/download", owner.candidateId(), cv.getId())
                        .param("disposition", "attachment")
                        .with(authentication(owner.auth())))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("Content-Disposition", org.hamcrest.Matchers.containsString("attachment")));

        mockMvc.perform(get("/v1/candidates/{candidateId}/cv/{cvVersionId}/download", owner.candidateId(), cv.getId())
                        .param("disposition", "inline")
                        .with(authentication(owner.auth())))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("Content-Disposition", org.hamcrest.Matchers.containsString("inline")));

        // Employer owning job applied to -> 200
        mockMvc.perform(get("/v1/candidates/{candidateId}/cv/{cvVersionId}/download", owner.candidateId(), cv.getId())
                        .with(authentication(empWithApp.auth())))
                .andExpect(status().isOk());

        // Admin -> 200
        mockMvc.perform(get("/v1/candidates/{candidateId}/cv/{cvVersionId}/download", owner.candidateId(), cv.getId())
                        .with(authentication(adminAuth)))
                .andExpect(status().isOk());

        // Other candidate -> 403
        mockMvc.perform(get("/v1/candidates/{candidateId}/cv/{cvVersionId}/download", owner.candidateId(), cv.getId())
                        .with(authentication(otherCand.auth())))
                .andExpect(status().isForbidden());

        // Other employer without application -> 403
        mockMvc.perform(get("/v1/candidates/{candidateId}/cv/{cvVersionId}/download", owner.candidateId(), cv.getId())
                        .with(authentication(empWithoutApp.auth())))
                .andExpect(status().isForbidden());

        // Unauthenticated -> 401
        mockMvc.perform(get("/v1/candidates/{candidateId}/cv/{cvVersionId}/download", owner.candidateId(), cv.getId()))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("5. Concurrent stage transitions serialized via pessimistic lock with continuous audit history")
    void concurrentStageTransitions() throws Exception {
        CandidateFixture cand = createCandidateFixture();
        EmployerFixture emp = createEmployerFixture("Stage Co", "QA Engineer");
        CvVersion cv = createReadyCv(cand);

        // Case 1: two concurrent new -> screening -> exactly 1 succeeds, 1 rejected
        ApplicationResponse app1 = applicationService.applyForJob(
                cand.candidateId(),
                cand.userId(),
                ApplicationApplyRequest.builder().jobId(emp.jobId()).cvVersionId(cv.getId()).build());

        ExecutorService executor = Executors.newFixedThreadPool(2);
        CountDownLatch ready1 = new CountDownLatch(2);
        CountDownLatch start1 = new CountDownLatch(1);
        AtomicInteger ok1 = new AtomicInteger();
        AtomicInteger fail1 = new AtomicInteger();
        List<Future<?>> f1 = new ArrayList<>();

        for (int i = 0; i < 2; i++) {
            f1.add(executor.submit(() -> {
                ready1.countDown();
                start1.await();
                try {
                    applicationService.updateStage(
                            app1.getApplicationId(),
                            emp.userId(),
                            ApplicationStageUpdateRequest.builder().toStage("screening").reason("concurrent").build());
                    ok1.incrementAndGet();
                } catch (RuntimeException ex) {
                    fail1.incrementAndGet();
                }
                return null;
            }));
        }
        assertThat(ready1.await(5, TimeUnit.SECONDS)).isTrue();
        start1.countDown();
        for (Future<?> f : f1) {
            f.get(10, TimeUnit.SECONDS);
        }

        assertThat(ok1.get()).isEqualTo(1);
        assertThat(fail1.get()).isEqualTo(1);

        // Case 2: concurrent new -> screening and new -> rejected
        EmployerFixture emp2 = createEmployerFixture("Stage2 Co", "QA Engineer 2");
        ApplicationResponse app2 = applicationService.applyForJob(
                cand.candidateId(),
                cand.userId(),
                ApplicationApplyRequest.builder().jobId(emp2.jobId()).cvVersionId(cv.getId()).build());

        CountDownLatch ready2 = new CountDownLatch(2);
        CountDownLatch start2 = new CountDownLatch(1);
        List<Future<?>> f2 = new ArrayList<>();
        for (String target : List.of("screening", "rejected")) {
            f2.add(executor.submit(() -> {
                ready2.countDown();
                start2.await();
                applicationService.updateStage(
                        app2.getApplicationId(),
                        emp2.userId(),
                        ApplicationStageUpdateRequest.builder().toStage(target).reason("race " + target).build());
                return null;
            }));
        }
        assertThat(ready2.await(5, TimeUnit.SECONDS)).isTrue();
        start2.countDown();
        for (Future<?> f : f2) {
            try {
                f.get(10, TimeUnit.SECONDS);
            } catch (java.util.concurrent.ExecutionException e) {
                assertThat(e.getCause())
                        .isInstanceOf(IllegalStateException.class)
                        .hasMessageContaining("rejected");
            }
        }
        executor.shutdown();

        // Verify continuous history chain matches final stage
        String finalStage = jdbcClient.sql("SELECT stage FROM applications WHERE id = ?")
                .param(app2.getApplicationId()).query(String.class).single();
        List<Map<String, Object>> history = jdbcClient.sql("""
                SELECT from_stage, to_stage
                FROM application_status_histories
                WHERE application_id = ?
                ORDER BY created_at ASC, id ASC
                """).param(app2.getApplicationId()).query().listOfRows();

        assertThat(history).isNotEmpty();
        assertThat(String.valueOf(history.get(history.size() - 1).get("to_stage"))).isEqualTo(finalStage);
        for (int i = 1; i < history.size(); i++) {
            assertThat(String.valueOf(history.get(i).get("from_stage")))
                    .isEqualTo(String.valueOf(history.get(i - 1).get("to_stage")));
        }
    }
}
