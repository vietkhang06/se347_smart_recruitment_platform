package com.matchajob.matching.service;

import com.matchajob.processing.model.ProcessingJob;
import com.matchajob.processing.service.ProcessingJobService;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.stereotype.Component;

import java.util.Optional;
import java.util.concurrent.Executor;
import java.util.concurrent.Semaphore;

/**
 * Background scheduler that polls PENDING APPLICATION_MATCHING jobs
 * and executes AI scoring asynchronously via MatchingService.
 *
 * Design: AI Worker calls (LLM + embeddings) take 2-5s each.
 * Async processing prevents blocking HTTP threads when candidates apply in bulk.
 * HR or client polls result via GET /v1/applications/{id}/match.
 */
@Component
@EnableScheduling
@ConditionalOnProperty(
        name = "matchajob.matching.processing.enabled",
        havingValue = "true",
        matchIfMissing = true
)
public class MatchingScheduler {

    private static final Logger log =
            LoggerFactory.getLogger(MatchingScheduler.class);

    private final ProcessingJobService processingJobService;
    private final MatchingService matchingService;
    private final int batchSize;
    private final Semaphore permits;
    private final Executor workerExecutor;
    private final ThreadPoolTaskExecutor managedExecutor;

    /**
     * Synchronous inline constructor preserved for unit tests.
     */
    public MatchingScheduler(
            ProcessingJobService processingJobService,
            MatchingService matchingService
    ) {
        this.processingJobService = processingJobService;
        this.matchingService = matchingService;
        this.batchSize = 1;
        this.permits = new Semaphore(1);
        this.workerExecutor = Runnable::run;
        this.managedExecutor = null;
    }

    @Autowired
    public MatchingScheduler(
            ProcessingJobService processingJobService,
            MatchingService matchingService,
            @Value("${matchajob.matching.processing.concurrency:4}") int concurrency,
            @Value("${matchajob.matching.processing.batch-size:10}") int batchSize
    ) {
        this.processingJobService = processingJobService;
        this.matchingService = matchingService;
        int safeConcurrency = Math.max(1, concurrency);
        this.batchSize = Math.max(1, batchSize);
        this.permits = new Semaphore(safeConcurrency);

        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(safeConcurrency);
        executor.setMaxPoolSize(safeConcurrency);
        executor.setQueueCapacity(safeConcurrency * 2);
        executor.setThreadNamePrefix("matching-worker-");
        executor.setWaitForTasksToCompleteOnShutdown(true);
        executor.setAwaitTerminationSeconds(30);
        executor.initialize();

        this.managedExecutor = executor;
        this.workerExecutor = executor;
    }

    @PreDestroy
    public void shutdown() {
        if (managedExecutor != null) {
            managedExecutor.shutdown();
        }
    }

    /**
     * Polls the matching queue, recovers expired leases, sweeps exhausted retries,
     * and dispatches up to {@code batchSize} jobs bounded by {@code concurrency}.
     *
     * ProcessingJobService is the single owner of queue acquisition.
     * MatchingService receives the exact claimed job and its lease token
     * and must not claim the job again.
     */
    @Scheduled(
            fixedDelayString =
                    "${matchajob.matching.processing.poll-delay-ms:1000}"
    )
    public void poll() {
        try {
            processingJobService.recoverExpiredMatchingLeases();
            processingJobService.failExhaustedPendingJobs();

            for (int i = 0; i < batchSize; i++) {
                if (!permits.tryAcquire()) {
                    break;
                }
                Optional<ProcessingJob> claimed;
                try {
                    claimed = processingJobService.claimNextMatchingJob();
                } catch (RuntimeException e) {
                    permits.release();
                    throw e;
                }
                if (claimed.isEmpty()) {
                    permits.release();
                    break;
                }
                ProcessingJob job = claimed.get();
                try {
                    workerExecutor.execute(() -> {
                        try {
                            processClaimedJob(job);
                        } finally {
                            permits.release();
                        }
                    });
                } catch (RuntimeException e) {
                    permits.release();
                    throw e;
                }
            }
        } catch (Exception e) {
            log.warn(
                    "Matching queue poll failed; cause={}",
                    e.getClass().getSimpleName(),
                    e
            );
        }
    }

    /**
     * Processes a job that has already been claimed by ProcessingJobService.
     *
     * MatchingService owns failure persistence and retry scheduling.
     * The scheduler must not update the same job state a second time.
     */
    private void processClaimedJob(ProcessingJob job) {

        log.info(
                "Claimed APPLICATION_MATCHING job: {} (attempt {})",
                job.getId(),
                job.getAttemptCount()
        );

        try {
            matchingService.evaluateApplicationMatch(job);

        } catch (MatchingException e) {
            // MatchingService owns failure persistence and retry scheduling.
            // The scheduler only reports the outcome.
            log.warn(
                    "Matching job {} stopped (code={}, retryable={}): {}",
                    job.getId(),
                    e.getCode(),
                    e.isRetryable(),
                    e.getMessage()
            );

        } catch (Exception e) {
            // Unexpected exceptions are logged here.
            // Normal RuntimeException paths are persisted by MatchingService
            // before they are rethrown.
            log.error(
                    "Matching job {} terminated unexpectedly; cause={}",
                    job.getId(),
                    e.getClass().getSimpleName(),
                    e
            );
        }
    }
}
