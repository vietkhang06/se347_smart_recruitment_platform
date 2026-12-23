package com.matchajob.cv.service;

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

@Component
@EnableScheduling
@ConditionalOnProperty(name = "matchajob.cv.processing.enabled", havingValue = "true", matchIfMissing = true)
public class CvProcessingScheduler {
    private static final Logger log = LoggerFactory.getLogger(CvProcessingScheduler.class);
    private final ProcessingJobService jobs;
    private final CvProcessingOrchestrator orchestrator;
    private final CvProcessingPersistenceService persistence;
    private final int batchSize;
    private final Semaphore permits;
    private final Executor workerExecutor;
    private final ThreadPoolTaskExecutor managedExecutor;

    /**
     * Synchronous inline constructor preserved for unit tests.
     */
    public CvProcessingScheduler(ProcessingJobService jobs, CvProcessingOrchestrator orchestrator,
            CvProcessingPersistenceService persistence) {
        this.jobs = jobs;
        this.orchestrator = orchestrator;
        this.persistence = persistence;
        this.batchSize = 1;
        this.permits = new Semaphore(1);
        this.workerExecutor = Runnable::run;
        this.managedExecutor = null;
    }

    @Autowired
    public CvProcessingScheduler(
            ProcessingJobService jobs,
            CvProcessingOrchestrator orchestrator,
            CvProcessingPersistenceService persistence,
            @Value("${matchajob.cv.processing.concurrency:2}") int concurrency,
            @Value("${matchajob.cv.processing.batch-size:10}") int batchSize) {
        this.jobs = jobs;
        this.orchestrator = orchestrator;
        this.persistence = persistence;
        int safeConcurrency = Math.max(1, concurrency);
        this.batchSize = Math.max(1, batchSize);
        this.permits = new Semaphore(safeConcurrency);

        ThreadPoolTaskExecutor executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(safeConcurrency);
        executor.setMaxPoolSize(safeConcurrency);
        executor.setQueueCapacity(safeConcurrency * 2);
        executor.setThreadNamePrefix("cv-worker-");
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

    @Scheduled(fixedDelayString = "${matchajob.cv.processing.poll-delay-ms:1000}")
    public void poll() {
        try {
            jobs.failExhaustedPendingJobs();
            persistence.recoverExpiredLeases();

            for (int i = 0; i < batchSize; i++) {
                if (!permits.tryAcquire()) {
                    break;
                }
                Optional<ProcessingJob> claimed;
                try {
                    claimed = jobs.claimNextCvJob();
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
                            orchestrator.processSingleJob(job);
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
            log.warn("CV queue poll failed; cause={}", e.getClass().getSimpleName());
        }
    }
}
