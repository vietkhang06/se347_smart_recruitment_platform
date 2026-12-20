package com.matchajob.application;

import com.matchajob.MatchaJobApplication;
import com.matchajob.application.dto.ApplicationApplyRequest;
import com.matchajob.application.dto.ApplicationResponse;
import com.matchajob.application.repository.ApplicationRepository;
import com.matchajob.application.repository.ApplicationStatusHistoryRepository;
import com.matchajob.application.service.ApplicationService;
import com.matchajob.application.service.ApplicationStateMachine;
import com.matchajob.cv.model.CvVersion;
import com.matchajob.cv.repository.ApplicationCvSnapshotRepository;
import com.matchajob.cv.repository.CvVersionRepository;
import com.matchajob.matching.repository.MatchResultRepository;
import com.matchajob.processing.service.ProcessingJobService;
import com.matchajob.security.ResourceOwnershipService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * P8-20: Real PostgreSQL integration tests for Vietnam timezone deadline policy,
 * concurrent duplicate application prevention, and CV snapshot immutability.
 */
@SpringBootTest(classes = MatchaJobApplication.class)
@AutoConfigureMockMvc
@ActiveProfiles({"test", "ai-stub"})
@Tag("integration")
@DisplayName("P8-20 Deadline (VN), Concurrency & CV Snapshot Integration Tests")
class ApplicationDeadlineConcurrencySnapshotIT {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ApplicationService applicationService;

    @Autowired
    private ApplicationRepository applicationRepository;

    @Autowired
    private ApplicationStatusHistoryRepository historyRepository;

    @Autowired
    private ApplicationCvSnapshotRepository snapshotRepository;

    @Autowired
    private CvVersionRepository cvVersionRepository;

    @Autowired
    private MatchResultRepository matchResultRepository;

    @Autowired
    private ProcessingJobService processingJobService;

    @Autowired
    private ApplicationStateMachine stateMachine;

    @Autowired
    private ResourceOwnershipService resourceOwnershipService;

    @Autowired
    private JdbcClient jdbcClient;

    private record CandidateFixture(UUID userId, UUID candidateId, Authentication auth) {}
    private record EmployerFixture(UUID userId, UUID companyId, Authentication auth) {}

    private ApplicationService serviceAt(Instant fixedInstant) {
        return new ApplicationService(
                applicationRepository,
                historyRepository,
                cvVersionRepository,
                snapshotRepository,
                matchResultRepository,
                processingJobService,
                stateMachine,
                jdbcClient,
                resourceOwnershipService,
                Clock.fixed(fixedInstant, ZoneOffset.UTC));
    }

    private CandidateFixture createCandidateFixture() {
        UUID userId = UUID.randomUUID();
        UUID candidateId = UUID.randomUUID();

        jdbcClient.sql("""
                INSERT INTO users (id, email, password_hash, full_name, role, status)
                VALUES (?, ?, 'hash', 'P820 Candidate', 'candidate', 'active')
                """)
                .params(userId, "p820_cand_" + userId + "@example.com")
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

    private EmployerFixture createEmployerFixture(String companyName) {
        UUID userId = UUID.randomUUID();
        UUID companyId = UUID.randomUUID();

        jdbcClient.sql("""
                INSERT INTO users (id, email, password_hash, full_name, role, status)
                VALUES (?, ?, 'hash', 'P820 Employer', 'employer', 'active')
                """)
                .params(userId, "p820_emp_" + userId + "@example.com")
                .update();

        jdbcClient.sql("""
                INSERT INTO companies (id, owner_id, name)
                VALUES (?, ?, ?)
                """)
                .params(companyId, userId, companyName)
                .update();

        Authentication auth = new UsernamePasswordAuthenticationToken(
                userId, null, List.of(new SimpleGrantedAuthority("ROLE_EMPLOYER")));
        return new EmployerFixture(userId, companyId, auth);
    }

    private UUID createJob(EmployerFixture emp, String status, LocalDate deadline, Instant deletedAt) {
        UUID jobId = UUID.randomUUID();
        jdbcClient.sql("""
                INSERT INTO jobs (
                    id, company_id, created_by, title, work_type, salary_mode, description, requirements,
                    status, deadline, deleted_at, created_at, updated_at
                )
                VALUES (?, ?, ?, 'P820 Job', 'full_time', 'negotiable', 'Desc', 'Req', ?, ?, ?, NOW(), NOW())
                """)
                .params(jobId, emp.companyId(), emp.userId(), status, deadline, deletedAt == null ? null : java.sql.Timestamp.from(deletedAt))
                .update();
        return jobId;
    }

    private CvVersion createCvVersion(UUID candidateId, String filePath, boolean active) {
        String sha256 = (UUID.randomUUID().toString() + UUID.randomUUID().toString()).replace("-", "");
        CvVersion cv = CvVersion.builder()
                .candidateId(candidateId)
                .fileName(filePath.substring(filePath.lastIndexOf('/') + 1))
                .filePath(filePath)
                .fileSizeBytes(2048)
                .mimeType("application/pdf")
                .sha256Hash(sha256)
                .active(active)
                .build();
        return cvVersionRepository.saveAndFlush(cv);
    }

    @Test
    @DisplayName("Vietnam timezone deadline boundary matrix & job status checks")
    void deadlineMatrixAndJobStatus() {
        EmployerFixture emp = createEmployerFixture("Deadline Co");
        Instant endOfDec18Vn = Instant.parse("2026-12-18T16:59:59Z"); // 2026-12-18 23:59:59+07:00
        Instant startOfDec19Vn = Instant.parse("2026-12-18T17:00:01Z"); // 2026-12-19 00:00:01+07:00

        ApplicationService dec18Service = serviceAt(endOfDec18Vn);
        ApplicationService dec19Service = serviceAt(startOfDec19Vn);

        // Yesterday (2026-12-17) at 2026-12-18 23:59:59+07:00 -> rejected
        CandidateFixture c1 = createCandidateFixture();
        CvVersion cv1 = createCvVersion(c1.candidateId(), "cvs/c1/v1.pdf", true);
        UUID yesterdayJob = createJob(emp, "active", LocalDate.of(2026, 12, 17), null);
        assertThatThrownBy(() -> dec18Service.applyForJob(c1.candidateId(), c1.userId(),
                ApplicationApplyRequest.builder().jobId(yesterdayJob).cvVersionId(cv1.getId()).build()))
                .isInstanceOf(IllegalStateException.class);
        assertThat(jdbcClient.sql("SELECT COUNT(*) FROM applications WHERE job_id = ?")
                .param(yesterdayJob).query(Long.class).single()).isZero();

        // Today (2026-12-18) at 2026-12-18 23:59:59+07:00 -> allowed
        UUID todayJob = createJob(emp, "active", LocalDate.of(2026, 12, 18), null);
        ApplicationResponse todayApp = dec18Service.applyForJob(c1.candidateId(), c1.userId(),
                ApplicationApplyRequest.builder().jobId(todayJob).cvVersionId(cv1.getId()).build());
        assertThat(todayApp.getApplicationId()).isNotNull();

        // Same deadline (2026-12-18) 2 seconds later (2026-12-19 00:00:01+07:00) -> rejected
        CandidateFixture c2 = createCandidateFixture();
        CvVersion cv2 = createCvVersion(c2.candidateId(), "cvs/c2/v1.pdf", true);
        assertThatThrownBy(() -> dec19Service.applyForJob(c2.candidateId(), c2.userId(),
                ApplicationApplyRequest.builder().jobId(todayJob).cvVersionId(cv2.getId()).build()))
                .isInstanceOf(IllegalStateException.class);

        // Tomorrow (2026-12-19) -> allowed
        UUID tomorrowJob = createJob(emp, "active", LocalDate.of(2026, 12, 19), null);
        assertThat(dec18Service.applyForJob(c2.candidateId(), c2.userId(),
                ApplicationApplyRequest.builder().jobId(tomorrowJob).cvVersionId(cv2.getId()).build()).getApplicationId()).isNotNull();

        // Null deadline & active -> allowed
        UUID openEndedJob = createJob(emp, "active", null, null);
        CandidateFixture c3 = createCandidateFixture();
        CvVersion cv3 = createCvVersion(c3.candidateId(), "cvs/c3/v1.pdf", true);
        assertThat(dec18Service.applyForJob(c3.candidateId(), c3.userId(),
                ApplicationApplyRequest.builder().jobId(openEndedJob).cvVersionId(cv3.getId()).build()).getApplicationId()).isNotNull();

        // Non-active or deleted jobs -> rejected with 0 applications
        for (UUID blockedJob : List.of(
                createJob(emp, "closed", LocalDate.of(2026, 12, 25), null),
                createJob(emp, "paused", LocalDate.of(2026, 12, 25), null),
                createJob(emp, "draft", LocalDate.of(2026, 12, 25), null),
                createJob(emp, "active", LocalDate.of(2026, 12, 25), Instant.now()))) {
            assertThatThrownBy(() -> dec18Service.applyForJob(c3.candidateId(), c3.userId(),
                    ApplicationApplyRequest.builder().jobId(blockedJob).cvVersionId(cv3.getId()).build()))
                    .isInstanceOfAny(IllegalStateException.class, IllegalArgumentException.class);
            assertThat(jdbcClient.sql("SELECT COUNT(*) FROM applications WHERE job_id = ?")
                    .param(blockedJob).query(Long.class).single()).isZero();
        }
    }

    @Test
    @DisplayName("Concurrent apply (2 threads & 5 threads) creates exactly 1 application, snapshot, history, and processing job")
    void concurrentDuplicateApply_createsOnlyOne() throws Exception {
        EmployerFixture emp = createEmployerFixture("Race Co");
        for (int threadCount : List.of(2, 5)) {
            CandidateFixture cand = createCandidateFixture();
            CvVersion cv = createCvVersion(cand.candidateId(), "cvs/" + cand.candidateId() + "/v1.pdf", true);
            UUID jobId = createJob(emp, "active", LocalDate.now().plusDays(5), null);

            String payload = """
                    {"jobId":"%s","cvVersionId":"%s","coverLetter":"Hello"}
                    """.formatted(jobId, cv.getId());

            ExecutorService executor = Executors.newFixedThreadPool(threadCount);
            CountDownLatch ready = new CountDownLatch(threadCount);
            CountDownLatch start = new CountDownLatch(1);
            AtomicInteger created = new AtomicInteger();
            AtomicInteger conflict = new AtomicInteger();
            AtomicInteger serverErrors = new AtomicInteger();
            List<Future<?>> futures = new ArrayList<>();

            for (int i = 0; i < threadCount; i++) {
                futures.add(executor.submit(() -> {
                    ready.countDown();
                    start.await();
                    int status = mockMvc.perform(post("/v1/applications")
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(payload)
                                    .with(authentication(cand.auth())))
                            .andReturn()
                            .getResponse()
                            .getStatus();
                    if (status == 201) {
                        created.incrementAndGet();
                    } else if (status == 409) {
                        conflict.incrementAndGet();
                    } else if (status >= 500) {
                        serverErrors.incrementAndGet();
                    }
                    return null;
                }));
            }

            assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
            start.countDown();
            for (Future<?> future : futures) {
                future.get(15, TimeUnit.SECONDS);
            }
            executor.shutdown();

            assertThat(created.get()).isEqualTo(1);
            assertThat(conflict.get()).isEqualTo(threadCount - 1);
            assertThat(serverErrors.get()).isZero();

            UUID appId = jdbcClient.sql("SELECT id FROM applications WHERE candidate_id = ? AND job_id = ?")
                    .params(cand.candidateId(), jobId).query(UUID.class).single();
            assertThat(jdbcClient.sql("SELECT COUNT(*) FROM applications WHERE candidate_id = ? AND job_id = ?")
                    .params(cand.candidateId(), jobId).query(Long.class).single()).isEqualTo(1L);
            assertThat(jdbcClient.sql("SELECT COUNT(*) FROM application_cv_snapshots WHERE application_id = ?")
                    .param(appId).query(Long.class).single()).isEqualTo(1L);
            assertThat(jdbcClient.sql("SELECT COUNT(*) FROM application_status_histories WHERE application_id = ?")
                    .param(appId).query(Long.class).single()).isEqualTo(1L);
            assertThat(jdbcClient.sql("SELECT COUNT(*) FROM processing_jobs WHERE idempotency_key = ?")
                    .param("app_match_" + appId).query(Long.class).single()).isEqualTo(1L);
        }
    }

    @Test
    @DisplayName("CV snapshot stays immutable after candidate uploads and activates CV v2")
    void cvSnapshotImmutableAfterCvSwitch() throws Exception {
        EmployerFixture emp = createEmployerFixture("Snapshot Co");
        CandidateFixture cand = createCandidateFixture();
        UUID jobId = createJob(emp, "active", LocalDate.now().plusDays(5), null);

        CvVersion cvV1 = createCvVersion(cand.candidateId(), "cvs/" + cand.candidateId() + "/v1.pdf", true);
        ApplicationResponse app = applicationService.applyForJob(
                cand.candidateId(),
                cand.userId(),
                ApplicationApplyRequest.builder().jobId(jobId).cvVersionId(cvV1.getId()).build());

        // Candidate adds CV v2 and activates it
        CvVersion cvV2 = createCvVersion(cand.candidateId(), "cvs/" + cand.candidateId() + "/v2.pdf", false);
        mockMvc.perform(put("/v1/candidates/{candidateId}/cv/{cvVersionId}/active", cand.candidateId(), cvV2.getId())
                        .with(authentication(cand.auth())))
                .andExpect(status().isOk());

        jdbcClient.sql("UPDATE candidate_profiles SET cv_url = ? WHERE id = ?")
                .params(cvV2.getFilePath(), cand.candidateId())
                .update();

        // DB assertions: snapshot & application still point to CV v1, while CV v2 is active
        String snapshotUrl = jdbcClient.sql("SELECT cv_snapshot_url FROM applications WHERE id = ?")
                .param(app.getApplicationId()).query(String.class).single();
        UUID snapshotCvId = jdbcClient.sql("SELECT cv_version_id FROM application_cv_snapshots WHERE application_id = ?")
                .param(app.getApplicationId()).query(UUID.class).single();
        Boolean v2Active = jdbcClient.sql("SELECT is_active FROM cv_versions WHERE id = ?")
                .param(cvV2.getId()).query(Boolean.class).single();

        assertThat(snapshotUrl).isEqualTo(cvV1.getFilePath());
        assertThat(snapshotCvId).isEqualTo(cvV1.getId());
        assertThat(v2Active).isTrue();

        // API assertions for both Candidate and Employer
        mockMvc.perform(get("/v1/applications/{id}", app.getApplicationId()).with(authentication(cand.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cvSnapshotUrl").value(cvV1.getFilePath()));

        mockMvc.perform(get("/v1/employer/applications/{id}", app.getApplicationId()).with(authentication(emp.auth())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cvSnapshotUrl").value(cvV1.getFilePath()));
    }
}
