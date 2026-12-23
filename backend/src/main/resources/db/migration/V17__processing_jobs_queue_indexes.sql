-- Partial indexes to accelerate queue claiming, expired-lease recovery, and failed/DLQ inspection.

CREATE INDEX IF NOT EXISTS idx_processing_jobs_claim
    ON processing_jobs (job_type, entity_type, retry_after)
    WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_processing_jobs_processing_lease
    ON processing_jobs (job_type, lease_expires_at)
    WHERE status = 'PROCESSING';

CREATE INDEX IF NOT EXISTS idx_processing_jobs_failed
    ON processing_jobs (job_type, updated_at DESC)
    WHERE status = 'FAILED';
