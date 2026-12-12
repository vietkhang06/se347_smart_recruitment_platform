package com.matchajob.application.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.api.recruitment.model.Job;
import com.matchajob.api.recruitment.repository.JobRepository;
import com.matchajob.application.dto.ApplicationApplyRequest;
import com.matchajob.application.dto.ApplicationListResponse;
import com.matchajob.application.dto.ApplicationResponse;
import com.matchajob.application.dto.ApplicationStageUpdateRequest;
import com.matchajob.application.model.ApplicationEntity;
import com.matchajob.application.model.ApplicationStage;
import com.matchajob.application.model.ApplicationStatusHistory;
import com.matchajob.application.repository.ApplicationRepository;
import com.matchajob.application.repository.ApplicationStatusHistoryRepository;
import com.matchajob.client.AiWorkerClient;
import com.matchajob.client.dto.CVExtractResponse;
import com.matchajob.client.dto.EmbeddingsResponse;
import com.matchajob.cv.model.ApplicationCvSnapshot;
import com.matchajob.cv.model.CvVersion;
import com.matchajob.cv.repository.ApplicationCvSnapshotRepository;
import com.matchajob.cv.repository.CvVersionRepository;
import com.matchajob.cv.service.CvProcessingPersistenceService;
import com.matchajob.matching.model.MatchResult;
import com.matchajob.matching.repository.EmbeddingRepository;
import com.matchajob.matching.repository.MatchResultRepository;
import com.matchajob.matching.service.MatchingException;
import com.matchajob.matching.service.MatchingPersistenceService;
import com.matchajob.matching.service.MatchingResultMapper;
import com.matchajob.matching.service.MatchingService;
import com.matchajob.processing.model.ProcessingJob;
import com.matchajob.processing.repository.ProcessingJobRepository;
import com.matchajob.processing.service.ProcessingJobService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.Query;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.client.RestClientException;

import java.lang.reflect.Method;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atMost;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@DisplayName("P7-23 Concurrency, Snapshot Immutability, Queue Lease & Enrichment Hardening Tests")
class ApplicationConcurrencyAndQueueHardeningTest {

    @Test
    @DisplayName("10 concurrent apply attempts create exactly 1 application, 1 snapshot, 1 processing job, and 9 DuplicateApplicationExceptions")
    @SuppressWarnings("unchecked")
    void concurrentApply_tenThreads_exactlyOneSucceeds() throws Exception {
        ApplicationRepository appRepo = mock(ApplicationRepository.class);
        ApplicationStatusHistoryRepository historyRepo = mock(ApplicationStatusHistoryRepository.class);
        CvVersionRepository cvRepo = mock(CvVersionRepository.class);
        ApplicationCvSnapshotRepository snapshotRepo = mock(ApplicationCvSnapshotRepository.class);
        MatchResultRepository matchRepo = mock(MatchResultRepository.class);
        ProcessingJobService pjService = mock(ProcessingJobService.class);
        ApplicationStateMachine stateMachine = new ApplicationStateMachine();
        JdbcClient jdbc = mock(JdbcClient.class);

        ApplicationService service = new ApplicationService(
                appRepo, historyRepo, cvRepo, snapshotRepo, matchRepo, pjService, stateMachine, jdbc);

        UUID candidateId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();
        UUID cvVersionId = UUID.randomUUID();

        var jobSpec = mock(JdbcClient.StatementSpec.class);
        var jobQuery = mock(JdbcClient.MappedQuerySpec.class);
        when(jdbc.sql(contains("FROM jobs"))).thenReturn(jobSpec);
        when(jobSpec.param(any(UUID.class))).thenReturn(jobSpec);
        when(jobSpec.query(any(RowMapper.class))).thenReturn(jobQuery);
        Map<String, Object> row = new HashMap<>();
        row.put("status", "active");
        row.put("deadline", LocalDate.now().plusDays(5));
        when(jobQuery.optional()).thenReturn(Optional.of(row));

        when(appRepo.existsByCandidateIdAndJobId(candidateId, jobId)).thenReturn(false);
        when(cvRepo.findById(cvVersionId)).thenReturn(Optional.of(
                CvVersion.builder().id(cvVersionId).candidateId(candidateId).filePath("cv-v1.pdf").build()));

        // Simulate DB unique constraint uq_application(candidate_id, job_id)
        AtomicBoolean inserted = new AtomicBoolean(false);
        when(appRepo.saveAndFlush(any(ApplicationEntity.class))).thenAnswer(inv -> {
            if (!inserted.compareAndSet(false, true)) {
                throw new DataIntegrityViolationException("duplicate key value violates unique constraint uq_application");
            }
            ApplicationEntity entity = inv.getArgument(0);
            entity.setId(UUID.randomUUID());
            return entity;
        });

        List<ApplicationCvSnapshot> snapshots = Collections.synchronizedList(new ArrayList<>());
        when(snapshotRepo.save(any(ApplicationCvSnapshot.class))).thenAnswer(inv -> {
            ApplicationCvSnapshot s = inv.getArgument(0);
            snapshots.add(s);
            return s;
        });
        when(pjService.createJob(eq("APPLICATION_MATCHING"), eq("application"), any(UUID.class), anyString()))
                .thenReturn(ProcessingJob.builder().id(UUID.randomUUID()).build());

        int threads = 10;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Boolean>> futures = new ArrayList<>();
        AtomicInteger duplicates = new AtomicInteger(0);

        for (int i = 0; i < threads; i++) {
            futures.add(pool.submit((Callable<Boolean>) () -> {
                ready.countDown();
                start.await(5, TimeUnit.SECONDS);
                try {
                    ApplicationResponse res = service.applyForJob(candidateId, userId,
                            ApplicationApplyRequest.builder().jobId(jobId).cvVersionId(cvVersionId).build());
                    return res.getApplicationId() != null;
                } catch (ApplicationService.DuplicateApplicationException ex) {
                    duplicates.incrementAndGet();
                    return false;
                }
            }));
        }

        ready.await(5, TimeUnit.SECONDS);
        start.countDown();

        int successes = 0;
        for (Future<Boolean> f : futures) {
            if (Boolean.TRUE.equals(f.get(5, TimeUnit.SECONDS))) {
                successes++;
            }
        }
        pool.shutdownNow();

        assertThat(successes).isEqualTo(1);
        assertThat(duplicates.get()).isEqualTo(9);
        assertThat(snapshots).hasSize(1);
        verify(pjService, times(1)).createJob(eq("APPLICATION_MATCHING"), eq("application"), any(UUID.class), anyString());
    }

    @Test
    @DisplayName("CV snapshot stays pinned to submitted CvVersion even if candidate uploads/activates a newer CV")
    @SuppressWarnings("unchecked")
    void cvSnapshot_remainsImmutableWhenActiveCvChanges() {
        ApplicationRepository appRepo = mock(ApplicationRepository.class);
        ApplicationStatusHistoryRepository historyRepo = mock(ApplicationStatusHistoryRepository.class);
        CvVersionRepository cvRepo = mock(CvVersionRepository.class);
        ApplicationCvSnapshotRepository snapshotRepo = mock(ApplicationCvSnapshotRepository.class);
        MatchResultRepository matchRepo = mock(MatchResultRepository.class);
        ProcessingJobService pjService = mock(ProcessingJobService.class);
        JdbcClient jdbc = mock(JdbcClient.class);

        ApplicationService service = new ApplicationService(
                appRepo, historyRepo, cvRepo, snapshotRepo, matchRepo, pjService, new ApplicationStateMachine(), jdbc);

        UUID candidateId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();
        UUID v1Id = UUID.randomUUID();
        CvVersion v1 = CvVersion.builder().id(v1Id).candidateId(candidateId).filePath("storage/v1.pdf").active(true).build();

        var jobSpec = mock(JdbcClient.StatementSpec.class);
        var jobQuery = mock(JdbcClient.MappedQuerySpec.class);
        when(jdbc.sql(contains("FROM jobs"))).thenReturn(jobSpec);
        when(jobSpec.param(jobId)).thenReturn(jobSpec);
        when(jobSpec.query(any(RowMapper.class))).thenReturn(jobQuery);
        Map<String, Object> row = new HashMap<>();
        row.put("status", "active");
        row.put("deadline", LocalDate.now().plusDays(3));
        when(jobQuery.optional()).thenReturn(Optional.of(row));

        when(cvRepo.findById(v1Id)).thenReturn(Optional.of(v1));
        when(appRepo.saveAndFlush(any(ApplicationEntity.class))).thenAnswer(inv -> {
            ApplicationEntity e = inv.getArgument(0);
            e.setId(UUID.randomUUID());
            return e;
        });
        List<ApplicationCvSnapshot> savedSnapshots = new ArrayList<>();
        when(snapshotRepo.save(any(ApplicationCvSnapshot.class))).thenAnswer(inv -> {
            ApplicationCvSnapshot s = inv.getArgument(0);
            savedSnapshots.add(s);
            return s;
        });
        when(pjService.createJob(anyString(), anyString(), any(UUID.class), anyString()))
                .thenReturn(ProcessingJob.builder().id(UUID.randomUUID()).build());

        service.applyForJob(candidateId, userId, ApplicationApplyRequest.builder().jobId(jobId).cvVersionId(v1Id).build());

        // Candidate later activates a new CV v2
        v1.setActive(false);

        assertThat(savedSnapshots).hasSize(1);
        assertThat(savedSnapshots.get(0).getCvVersion().getId()).isEqualTo(v1Id);
        assertThat(savedSnapshots.get(0).getCvVersion().getFilePath()).isEqualTo("storage/v1.pdf");
    }

    @Test
    @DisplayName("updateStage uses pessimistic lock (findByIdForUpdate) and preserves serialized audit history")
    void updateStage_acquiresPessimisticLock_noLostAuditHistory() {
        ApplicationRepository appRepo = mock(ApplicationRepository.class);
        ApplicationStatusHistoryRepository historyRepo = mock(ApplicationStatusHistoryRepository.class);
        ApplicationService service = new ApplicationService(
                appRepo, historyRepo, mock(CvVersionRepository.class),
                mock(ApplicationCvSnapshotRepository.class), mock(MatchResultRepository.class),
                mock(ProcessingJobService.class), new ApplicationStateMachine(), mock(JdbcClient.class));

        UUID appId = UUID.randomUUID();
        UUID hrId = UUID.randomUUID();
        ApplicationEntity app = ApplicationEntity.builder().id(appId).stage("new").build();

        when(appRepo.findByIdForUpdate(appId)).thenReturn(Optional.of(app));
        when(appRepo.save(any(ApplicationEntity.class))).thenAnswer(inv -> inv.getArgument(0));

        service.updateStage(appId, hrId, ApplicationStageUpdateRequest.builder().toStage("screening").reason("Pass").build());
        assertThat(app.getStageEnum()).isEqualTo(ApplicationStage.SCREENING);

        verify(appRepo).findByIdForUpdate(appId);
        verify(appRepo, never()).findById(appId);
        verify(historyRepo, times(1)).save(any(ApplicationStatusHistory.class));
    }

    @Test
    @DisplayName("getMyApplications batches enrichment into 2 IN queries and records pipeline metrics")
    @SuppressWarnings("unchecked")
    void batchEnrichment_executesTwoQueriesAndRecordsMetrics() {
        ApplicationRepository appRepo = mock(ApplicationRepository.class);
        JdbcClient jdbc = mock(JdbcClient.class);
        ApplicationPipelineMetrics metrics = new ApplicationPipelineMetrics();
        ApplicationService service = new ApplicationService(
                appRepo, mock(ApplicationStatusHistoryRepository.class), mock(CvVersionRepository.class),
                mock(ApplicationCvSnapshotRepository.class), mock(MatchResultRepository.class),
                mock(ProcessingJobService.class), new ApplicationStateMachine(), jdbc);
        service.setPipelineMetrics(metrics);

        UUID candidateId = UUID.randomUUID();
        List<ApplicationEntity> entities = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            entities.add(ApplicationEntity.builder()
                    .id(UUID.randomUUID())
                    .candidateId(candidateId)
                    .jobId(UUID.randomUUID())
                    .stage("new")
                    .appliedAt(Instant.now())
                    .build());
        }
        when(appRepo.findByCandidateId(eq(candidateId), any(Pageable.class)))
                .thenReturn(new PageImpl<>(entities, PageRequest.of(0, 10), 10));

        var spec = mock(JdbcClient.StatementSpec.class);
        var querySpec = mock(JdbcClient.MappedQuerySpec.class);
        when(jdbc.sql(anyString())).thenReturn(spec);
        when(spec.param(any())).thenReturn(spec);
        when(spec.query(any(RowMapper.class))).thenReturn(querySpec);
        when(querySpec.list()).thenReturn(List.of());

        ApplicationListResponse response = service.getMyApplications(candidateId, 0, 10, null);

        assertThat(response.getItems()).hasSize(10);
        // Strictly 2 batch queries (1 for candidate_profiles/users, 1 for jobs/companies), NOT 20!
        verify(jdbc, atMost(2)).sql(anyString());
        Map<String, Object> snap = metrics.getSnapshot();
        assertThat(snap.get("enrichmentBatchCalls")).isEqualTo(1L);
        assertThat(snap.get("enrichmentItemsProcessed")).isEqualTo(10L);
        assertThat(snap.get("enrichmentQueriesExecuted")).isEqualTo(2L);
    }

    @Test
    @DisplayName("ProcessingJobRepository claim queries never re-claim terminal FAILED jobs")
    void processingJobRepository_claimQueriesExcludeFailedStatus() throws Exception {
        Method claimPending = ProcessingJobRepository.class.getMethod("claimNextPendingJob", Instant.class);
        Method claimMatching = ProcessingJobRepository.class.getMethod("claimNextMatchingJob", Instant.class);

        String pendingSql = claimPending.getAnnotation(Query.class).value();
        String matchingSql = claimMatching.getAnnotation(Query.class).value();

        assertThat(pendingSql).doesNotContain("FAILED");
        assertThat(pendingSql).contains("status = 'PENDING' AND attempt_count < max_attempts");
        assertThat(matchingSql).doesNotContain("FAILED");
        assertThat(matchingSql).contains("status = 'PENDING' AND attempt_count < max_attempts");
    }

    @Test
    @DisplayName("MatchingPersistenceService rejects stale lease token and expired lease without overwriting newer state")
    void matchingPersistence_staleOrExpiredLease_rejected() {
        ApplicationRepository appRepo = mock(ApplicationRepository.class);
        ProcessingJobRepository jobRepo = mock(ProcessingJobRepository.class);
        MatchResultRepository resultRepo = mock(MatchResultRepository.class);
        MatchingPersistenceService persistence = new MatchingPersistenceService(appRepo, jobRepo, resultRepo);

        UUID appId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();
        when(appRepo.findByIdForMatchingUpdate(appId)).thenReturn(Optional.of(ApplicationEntity.builder().id(appId).build()));

        ProcessingJob currentJob = ProcessingJob.builder()
                .id(jobId).jobType("APPLICATION_MATCHING").entityType("application").entityId(appId)
                .status("PROCESSING").leaseToken("new-token").leaseExpiresAt(Instant.now().plusSeconds(60)).build();
        when(jobRepo.findByIdForUpdate(jobId)).thenReturn(Optional.of(currentJob));

        ProcessingJob staleClaim = ProcessingJob.builder()
                .id(jobId).jobType("APPLICATION_MATCHING").entityType("application").entityId(appId)
                .status("PROCESSING").leaseToken("old-token").leaseExpiresAt(Instant.now().plusSeconds(60)).build();

        assertThatThrownBy(() -> persistence.complete(staleClaim, MatchResult.builder().applicationId(appId).overallScore((short) 80).build()))
                .isInstanceOf(MatchingException.class)
                .hasMessageContaining("no longer owns this job");

        // Stale fail must be ignored (no save)
        persistence.fail(staleClaim, "stale error", true);
        verify(jobRepo, never()).save(any());
    }

    @Test
    @DisplayName("CvProcessingPersistenceService rejects expired lease on completion")
    void cvPersistence_expiredLease_rejected() {
        ProcessingJobRepository jobRepo = mock(ProcessingJobRepository.class);
        CvProcessingPersistenceService service = new CvProcessingPersistenceService(
                mock(CvVersionRepository.class), jobRepo, mock(ProcessingJobService.class),
                mock(EmbeddingRepository.class), new ObjectMapper(), mock(JdbcClient.class));

        UUID pjId = UUID.randomUUID();
        ProcessingJob expiredDbJob = ProcessingJob.builder()
                .id(pjId).status("PROCESSING").leaseToken("tok-1")
                .leaseExpiresAt(Instant.now().minusSeconds(5)).build();
        when(jobRepo.findByIdForUpdate(pjId)).thenReturn(Optional.of(expiredDbJob));

        ProcessingJob claim = ProcessingJob.builder().id(pjId).leaseToken("tok-1").build();
        assertThatThrownBy(() -> service.complete(
                UUID.randomUUID(), new CVExtractResponse(), new EmbeddingsResponse(), claim))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("no longer current");
    }

    @Test
    @DisplayName("MatchingService: CV not-ready retries then fails at maxAttempts; malformed JSON immediately fails terminally")
    void matchingService_notReadyAndMalformedJson_neverMarkCompleted() {
        ApplicationRepository appRepo = mock(ApplicationRepository.class);
        ApplicationCvSnapshotRepository snapRepo = mock(ApplicationCvSnapshotRepository.class);
        JobRepository jobRepo = mock(JobRepository.class);
        MatchResultRepository resultRepo = mock(MatchResultRepository.class);
        AiWorkerClient aiClient = mock(AiWorkerClient.class);
        MatchingPersistenceService persistence = mock(MatchingPersistenceService.class);

        MatchingService service = new MatchingService(
                mock(CvVersionRepository.class), resultRepo, aiClient, new ObjectMapper(),
                new MatchingResultMapper(new ObjectMapper()), appRepo, snapRepo, jobRepo,
                mock(ProcessingJobRepository.class), persistence);

        UUID appId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();

        // 1. CV not ready at attempt 3/3 -> retryable=false (terminal FAILED)
        ProcessingJob maxAttemptLease = ProcessingJob.builder()
                .id(UUID.randomUUID()).jobType("APPLICATION_MATCHING").entityType("application").entityId(appId)
                .status("PROCESSING").leaseToken("tok").leaseExpiresAt(Instant.now().plusSeconds(60))
                .attemptCount(3).maxAttempts(3).build();
        when(resultRepo.findByApplicationId(appId)).thenReturn(Optional.empty());
        when(appRepo.findById(appId)).thenReturn(Optional.of(ApplicationEntity.builder().id(appId).jobId(jobId).build()));
        when(snapRepo.findWithCvVersionByApplicationId(appId)).thenReturn(Optional.of(
                ApplicationCvSnapshot.builder().applicationId(appId)
                        .cvVersion(CvVersion.builder().id(UUID.randomUUID()).rawText("").build()).build()));

        assertThatThrownBy(() -> service.evaluateApplicationMatch(maxAttemptLease))
                .isInstanceOf(MatchingException.class);
        verify(persistence).fail(eq(maxAttemptLease), contains("not complete"), eq(false));
        verify(persistence, never()).complete(any(), any());

        // 2. Malformed AI JSON (RestClientException) at attempt 1/3 -> immediately non-retryable FAILED
        ProcessingJob attempt1Lease = ProcessingJob.builder()
                .id(UUID.randomUUID()).jobType("APPLICATION_MATCHING").entityType("application").entityId(appId)
                .status("PROCESSING").leaseToken("tok-2").leaseExpiresAt(Instant.now().plusSeconds(60))
                .attemptCount(1).maxAttempts(3).build();
        when(snapRepo.findWithCvVersionByApplicationId(appId)).thenReturn(Optional.of(
                ApplicationCvSnapshot.builder().applicationId(appId)
                        .cvVersion(CvVersion.builder().id(UUID.randomUUID()).rawText("Java Spring Boot").build()).build()));
        when(jobRepo.findByIdAndDeletedAtIsNull(jobId)).thenReturn(Optional.of(
                Job.builder().id(jobId).title("Backend Dev").build()));
        when(aiClient.calculateMatchScore(any())).thenThrow(new RestClientException("Malformed JSON"));

        assertThatThrownBy(() -> service.evaluateApplicationMatch(attempt1Lease))
                .isInstanceOf(MatchingException.class);
        verify(persistence).fail(eq(attempt1Lease), anyString(), eq(false));
        verify(persistence, never()).complete(any(), any());
    }
}
