-- Add performance indexes for job filtering (V11)
-- idx_jobs_status_deleted_at already exists from V7, only adding missing company index
CREATE INDEX IF NOT EXISTS idx_jobs_company_deleted_at ON jobs(company_id, deleted_at);
