package com.matchajob.processing.service;

import com.matchajob.processing.model.ProcessingJob;
import com.matchajob.processing.repository.ProcessingJobRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.domain.PageRequest;

@Service
public class ProcessingJobService {

    private static final Logger log = LoggerFactory.getLogger(ProcessingJobService.class);

    private final ProcessingJobRepository jobRepository;

    public ProcessingJobService(ProcessingJobRepository jobRepository) {
        this.jobRepository = jobRepository;
    }

    @Transactional
    public ProcessingJob createJob(String jobType, String entityType, UUID entityId, String idempotencyKey) {
        Optional<ProcessingJob> existing = jobRepository.findByIdempotencyKey(idempotencyKey);
        if (existing.isPresent()) {
            log.info("Returning existing processing job for idempotency key: {}", idempotencyKey);
            return existing.get();
        }

        ProcessingJob job = ProcessingJob.builder()
                .jobType(jobType)
                .entityType(entityType)
                .entityId(entityId)
                .idempotencyKey(idempotencyKey)
                .status("PENDING")
                .attemptCount(0)
                .maxAttempts(3)
                .retryAfter(Instant.now())
                .createdAt(Instant.now())
                .updatedAt(Instant.now())
                .build();

        try {
            return jobRepository.save(job);
        } catch (DataIntegrityViolationException ex) {
            log.warn("Concurrent job creation race detected for key {}, returning existing record", idempotencyKey);
            return jobRepository.findByIdempotencyKey(idempotencyKey).orElseThrow(() -> ex);
        }
    }

    @Transactional
    public Optional<ProcessingJob> claimNextJob() {
        Instant now = Instant.now();
        Optional<ProcessingJob> jobOpt = jobRepository.claimNextPendingJob(now);

        if (jobOpt.isPresent()) {
            ProcessingJob job = jobOpt.get();
            job.setStatus("PROCESSING");
            job.setStartedAt(now);
            job.setAttemptCount(job.getAttemptCount() + 1);
            job.setLeaseToken(UUID.randomUUID().toString());
            job.setLeaseExpiresAt(now.plus(Duration.ofSeconds(120)));
            job.setUpdatedAt(now);
            jobRepository.save(job);
            log.info("Claimed processing job: {} (type: {}, attempt: {})", job.getId(), job.getJobType(), job.getAttemptCount());
            return Optional.of(job);
        }

        return Optional.empty();
    }

    @Transactional
    public ProcessingJob startJob(UUID jobId) {
        return jobRepository.findById(jobId).map(job -> {
            if (!"PROCESSING".equals(job.getStatus())) {
                job.setStatus("PROCESSING");
                job.setStartedAt(Instant.now());
                job.setAttemptCount(job.getAttemptCount() + 1);
                job.setUpdatedAt(Instant.now());
                return jobRepository.save(job);
            }
            return job;
        }).orElse(null);
    }

    @Transactional
    public void markJobCompleted(UUID jobId) {
        jobRepository.findById(jobId).ifPresent(job -> {
            job.setStatus("COMPLETED");
            job.setLeaseToken(null);
            job.setLeaseExpiresAt(null);
            job.setCompletedAt(Instant.now());
            job.setUpdatedAt(Instant.now());
            jobRepository.save(job);
            log.info("Marked processing job {} as COMPLETED", jobId);
        });
    }

    @Transactional
    public void markJobFailed(UUID jobId, String errorMessage, boolean retryable) {
        jobRepository.findById(jobId).ifPresent(job -> {
            Instant now = Instant.now();
            job.setUpdatedAt(now);
            job.setLastError(errorMessage);
            job.setLeaseToken(null);
            if ("PENDING".equals(job.getStatus())) {
                job.setAttemptCount(job.getAttemptCount() + 1);
            }

            if (retryable && job.getAttemptCount() < job.getMaxAttempts()) {
                long backoffSeconds = Math.min(300L, (1L << Math.min(job.getAttemptCount(), 10)) * 2L);
                job.setStatus("PENDING");
                job.setRetryAfter(now.plusSeconds(backoffSeconds));
                log.warn("Job {} failed (transient). Rescheduled retry in {}s. Error: {}", jobId, backoffSeconds, errorMessage);
            } else {
                job.setStatus("FAILED");
                log.error("Job {} permanently FAILED (attempts: {}/{}). Error: {}", jobId, job.getAttemptCount(), job.getMaxAttempts(), errorMessage);
            }
            jobRepository.save(job);
        });
    }

    @Transactional
    public int recoverExpiredLeases() {
        int count = jobRepository.recoverExpiredLeases(Instant.now());
        if (count > 0) {
            log.info("Recovered {} expired processing job lease(s)", count);
        }
        return count;
    }

    public Optional<ProcessingJob> getJob(UUID jobId) {
        return jobRepository.findById(jobId);
    }

    public Optional<ProcessingJob> getJobByIdempotencyKey(String idempotencyKey) {
        return jobRepository.findByIdempotencyKey(idempotencyKey);
    }

    @Transactional
    public Optional<ProcessingJob> claimNextCvJob() {
        Instant now = Instant.now();
        return jobRepository.claimNextCvJob(now).map(job -> {
            startCvLease(job, now);
            return jobRepository.save(job);
        });
    }

    @Transactional
    public Optional<ProcessingJob> claimNextMatchingJob() {
        Instant now = Instant.now();
        return jobRepository.claimNextMatchingJob(now).map(job -> {
            startCvLease(job, now);
            return jobRepository.save(job);
        });
    }

    @Transactional
    public int recoverExpiredMatchingLeases() {
        int count = jobRepository.recoverExpiredMatchingLeases(Instant.now());
        if (count > 0) {
            log.info("Recovered {} expired matching job lease(s)", count);
        }
        return count;
    }

    /**
     * Sweeps any PENDING jobs whose attempt_count has already reached max_attempts into FAILED
     * so they are surfaced as terminal failures rather than silently ignored by claim queries.
     */
    @Transactional
    public int failExhaustedPendingJobs() {
        int count = jobRepository.failExhaustedPendingJobs(Instant.now());
        if (count > 0) {
            log.warn("Marked {} retry-exhausted PENDING job(s) as FAILED", count);
        }
        return count;
    }

    /**
     * Idempotently resets a FAILED, retry-exhausted, COMPLETED, or lease-expired job back to
     * PENDING so it can be re-analyzed. If no job exists for the key, creates one. If a live
     * worker currently holds a lease, throws {@link ProcessingJobConflictException}.
     */
    @Transactional
    public ProcessingJob requeueForReanalysis(String jobType, String entityType, UUID entityId, String idempotencyKey) {
        Optional<ProcessingJob> existingOpt = jobRepository.findByIdempotencyKeyForUpdate(idempotencyKey);
        if (existingOpt.isEmpty()) {
            return createJob(jobType, entityType, entityId, idempotencyKey);
        }
        ProcessingJob job = existingOpt.get();
        if (!Objects.equals(jobType, job.getJobType())
                || !Objects.equals(entityType, job.getEntityType())
                || !Objects.equals(entityId, job.getEntityId())) {
            throw new IllegalStateException("Processing job metadata does not match target entity for key: " + idempotencyKey);
        }
        return resetJobForReanalysis(job);
    }

    /**
     * Requeues an existing processing job by ID. Throws {@link NoSuchElementException} if not found
     * or {@link ProcessingJobConflictException} if a live worker lease is currently active.
     */
    @Transactional
    public ProcessingJob requeueById(UUID jobId) {
        ProcessingJob job = jobRepository.findByIdForUpdate(jobId)
                .orElseThrow(() -> new NoSuchElementException("Processing job not found: " + jobId));
        return resetJobForReanalysis(job);
    }

    /**
     * Lists failed jobs (Dead Letter Queue view) optionally filtered by jobType.
     */
    @Transactional(readOnly = true)
    public List<ProcessingJob> listFailedJobs(String jobType, int limit) {
        int boundedLimit = Math.max(1, Math.min(limit, 200));
        PageRequest page = PageRequest.of(0, boundedLimit);
        if (jobType != null && !jobType.isBlank()) {
            return jobRepository.findByStatusAndJobTypeOrderByUpdatedAtDesc("FAILED", jobType.trim(), page);
        }
        return jobRepository.findByStatusOrderByUpdatedAtDesc("FAILED", page);
    }

    /**
     * Bulk-requeues up to {@code limit} FAILED jobs (optionally filtered by jobType).
     */
    @Transactional
    public int requeueFailedJobs(String jobType, int limit) {
        List<ProcessingJob> failed = listFailedJobs(jobType, limit);
        int count = 0;
        for (ProcessingJob job : failed) {
            ProcessingJob locked = jobRepository.findByIdForUpdate(job.getId()).orElse(null);
            if (locked != null && "FAILED".equals(locked.getStatus())) {
                resetJobForReanalysis(locked);
                count++;
            }
        }
        if (count > 0) {
            log.info("Bulk requeued {} FAILED processing job(s) (jobType={})", count, jobType);
        }
        return count;
    }

    private ProcessingJob resetJobForReanalysis(ProcessingJob job) {
        Instant now = Instant.now();
        if ("PROCESSING".equals(job.getStatus())
                && job.getLeaseExpiresAt() != null
                && job.getLeaseExpiresAt().isAfter(now)) {
            throw new ProcessingJobConflictException("Processing job " + job.getId() + " is currently in progress.");
        }
        if ("PENDING".equals(job.getStatus()) && job.getAttemptCount() < job.getMaxAttempts()) {
            log.info("Processing job {} is already PENDING with attempts remaining ({}/{})",
                    job.getId(), job.getAttemptCount(), job.getMaxAttempts());
            return job;
        }
        job.setStatus("PENDING");
        job.setAttemptCount(0);
        job.setRetryAfter(now);
        job.setLastError(null);
        job.setLeaseToken(null);
        job.setLeaseExpiresAt(null);
        job.setStartedAt(null);
        job.setCompletedAt(null);
        job.setUpdatedAt(now);
        ProcessingJob saved = jobRepository.save(job);
        log.info("Requeued processing job {} (type={}, entityId={}) for re-analysis",
                saved.getId(), saved.getJobType(), saved.getEntityId());
        return saved;
    }

    @Transactional
    public Optional<ProcessingJob> startCvJob(ProcessingJob submitted) {
        return jobRepository.findByIdForUpdate(submitted.getId()).flatMap(job -> {
            if ("PROCESSING".equals(job.getStatus())) {
                return submitted.getLeaseToken() != null && submitted.getLeaseToken().equals(job.getLeaseToken())
                        ? Optional.of(job) : Optional.empty();
            }
            if (!"PENDING".equals(job.getStatus()) || job.getAttemptCount() >= job.getMaxAttempts()) {
                return Optional.empty();
            }
            startCvLease(job, Instant.now());
            return Optional.of(jobRepository.save(job));
        });
    }

    private void startCvLease(ProcessingJob job, Instant now) {
        job.setStatus("PROCESSING");
        job.setStartedAt(now);
        job.setAttemptCount(job.getAttemptCount() + 1);
        job.setLeaseToken(UUID.randomUUID().toString());
        job.setLeaseExpiresAt(now.plusSeconds(120));
        job.setUpdatedAt(now);
    }
}
