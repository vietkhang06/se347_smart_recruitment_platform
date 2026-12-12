\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.flyway_schema_history IN EXCLUSIVE MODE;
DO $$
DECLARE
    migration record;
    expected record;
    actual text;
BEGIN
    SELECT * INTO STRICT migration FROM public.flyway_schema_history WHERE version = '7';
    IF NOT migration.success OR migration.type <> 'SQL'
       OR migration.script <> 'V7__job_performance_and_stats_indexes.sql'
       OR migration.description <> 'job performance and stats indexes'
       OR migration.checksum IS NULL
       OR migration.checksum NOT IN (-642267012, 805328429, 1971385371) THEN
        RAISE EXCEPTION 'Unknown V7 history: stop and investigate; no repair performed';
    END IF;
    -- Only CREATE INDEX gained IF NOT EXISTS in these known historical artifacts.
    FOR expected IN SELECT * FROM (VALUES
        ('idx_jobs_category_id', 'jobs', 'category_id'),
        ('idx_jobs_created_at', 'jobs', 'created_at'),
        ('idx_jobs_deleted_at', 'jobs', 'deleted_at'),
        ('idx_jobs_status_deleted_at', 'jobs', 'status, deleted_at'),
        ('idx_job_skills_job_id', 'job_skills', 'job_id'),
        ('idx_job_skills_skill_id', 'job_skills', 'skill_id')
    ) AS indexes(name, relation, columns) LOOP
        SELECT pg_get_indexdef(indexrelid) INTO actual
        FROM pg_index WHERE indexrelid = to_regclass('public.' || expected.name)
          AND indisvalid AND indisready;
        IF actual IS DISTINCT FROM format('CREATE INDEX %s ON public.%s USING btree (%s)',
                expected.name, expected.relation, expected.columns) THEN
            RAISE EXCEPTION 'V7 index drift/missing: %, found %', expected.name, actual;
        END IF;
    END LOOP;
END $$;
SELECT version, checksum, script FROM public.flyway_schema_history WHERE version = '7';
\if :apply
UPDATE public.flyway_schema_history SET checksum = 1971385371
WHERE version = '7' AND checksum IN (-642267012, 805328429);
COMMIT;
\else
ROLLBACK;
\endif
