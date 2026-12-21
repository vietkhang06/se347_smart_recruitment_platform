-- ==============================================================================
-- Migration: V16__job_search_performance_indexes.sql
-- Project: MatchaJob Backend (SE347)
-- Phase: Phase 8 (P8-17 Job Search Performance Optimization)
-- Description: Partial composite indexes and pg_trgm GIN indexes for active job
--              search, combined filtering, deterministic sorting, and EXISTS
--              skill filtering at 1k-10k+ scale.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. Active jobs deterministic sort & pagination indexes
CREATE INDEX IF NOT EXISTS idx_jobs_active_posted_id
    ON jobs (posted_at DESC, id DESC)
    WHERE deleted_at IS NULL AND LOWER(status) = 'active';

CREATE INDEX IF NOT EXISTS idx_jobs_active_salary_desc_id
    ON jobs (salary_max DESC NULLS LAST, id DESC)
    WHERE deleted_at IS NULL AND LOWER(status) = 'active';

CREATE INDEX IF NOT EXISTS idx_jobs_active_title_asc_id
    ON jobs (title ASC, id ASC)
    WHERE deleted_at IS NULL AND LOWER(status) = 'active';

-- 2. Combined filter composite partial index (category + level + work_type + salary sort)
CREATE INDEX IF NOT EXISTS idx_jobs_active_filter_composite
    ON jobs (category_id, LOWER(level), LOWER(work_type), salary_max DESC NULLS LAST, id DESC)
    WHERE deleted_at IS NULL AND LOWER(status) = 'active';

-- 3. Trigram GIN indexes for substring keyword and location search (LOWER(...) LIKE '%...%')
CREATE INDEX IF NOT EXISTS idx_jobs_active_title_trgm
    ON jobs USING gin (LOWER(title) gin_trgm_ops)
    WHERE deleted_at IS NULL AND LOWER(status) = 'active';

CREATE INDEX IF NOT EXISTS idx_jobs_active_location_trgm
    ON jobs USING gin (LOWER(location) gin_trgm_ops)
    WHERE deleted_at IS NULL AND LOWER(status) = 'active';

CREATE INDEX IF NOT EXISTS idx_companies_name_trgm
    ON companies USING gin (LOWER(name) gin_trgm_ops)
    WHERE deleted_at IS NULL;

-- 4. Covering composite index for EXISTS skill filtering without DISTINCT
CREATE INDEX IF NOT EXISTS idx_job_skills_skill_job
    ON job_skills (skill_id, job_id);
