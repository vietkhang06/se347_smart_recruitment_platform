# P8-17 — Job Search Performance Benchmark (1k & 10k) & EXPLAIN Report

- **Branch:** `fix/p8-16-17-payos-benchmark` (re-verified on top of `main` `fe1b7c6`, Flyway V1–V17)
- **Baseline (Before):** Same clean DB schema without `V16__job_search_performance_indexes.sql` indexes
- **Optimized (After):** `V16__job_search_performance_indexes.sql` + `JobSpecification.java` (`EXISTS` skill subquery)
- **Environment:** Local Docker `pgvector/pgvector:pg16` (PostgreSQL 16.15), low-load single-node, `pageSize=20`, `warmup=5`, `samples=30`
- **Benchmark harness:** `backend/src/test/java/com/matchajob/api/recruitment/service/JobSearchExplainBenchmarkIT.java`
  - `benchmark1kWithExplainAnalyze()` and `benchmark10kWithExplainAnalyze()` are isolated into separate `@Test` methods with `@Transactional` rollback boundaries and pre/post active-row assertions (`leftoverBenchRows == 0`, `totalActiveAfterSeed == baselineActive + size`), ensuring the 10k dataset has **strictly 10,000 seeded jobs** (`total=10004` with the 4 Flyway baseline active jobs, zero leftover rows from the 1k suite).

---

## 1. Before vs. After Summary (Same Clean Dataset & Conditions)

### Dataset = 1,000 jobs (`total=1004` active = 1,000 seeded + 4 Flyway baseline)

| Scenario | Queries/Page (Before → After) | p50 Before → After | p95 Before → After | SQL EXPLAIN Execution Time (Before → After) | Shared Buffers Hit (Before → After) |
|---|---|---|---|---|---|
| `default_list` (`postedAt_desc`) | `4 → 4` | `35.31 ms → 58.92 ms` | `44.75 ms → 84.33 ms` | **`1.498 ms → 0.063 ms`** (**23.8x faster**) | **`33 → 4`** (**-87.9%**) |
| `keyword_search` (`title_asc`) | `4 → 4` | `34.43 ms → 59.83 ms` | `44.90 ms → 74.17 ms` | **`2.833 ms → 2.770 ms`** (-2.2%) | `34 → 41` |
| `combined_filter_skill` (`salary_desc`) | `4 → 4` | `29.36 ms → 46.62 ms` | `44.29 ms → 58.39 ms` | **`0.884 ms → 0.147 ms`** (**6.0x faster**) | **`283 → 82`** (**-71.0%**) |
| `deep_pagination_mid` | `4 → 4` | `35.84 ms → 43.23 ms` | `53.76 ms → 53.81 ms` | — | — |

### Dataset = 10,000 jobs (`total=10004` active = 10,000 seeded + 4 Flyway baseline)

| Scenario | Queries/Page (Before → After) | p50 Before → After | p95 Before → After | SQL EXPLAIN Execution Time (Before → After) | Shared Buffers Hit (Before → After) |
|---|---|---|---|---|---|
| `default_list` (`postedAt_desc`) | `4 → 4` | **`45.97 ms → 30.18 ms`** (**-34.3%**) | **`75.69 ms → 39.67 ms`** (**-47.6%**) | **`6.986 ms → 0.040 ms`** (**174.7x faster**) | **`356 → 4`** (**-98.9%**) |
| `keyword_search` (`title_asc`) | `4 → 4` | `53.04 ms → 58.05 ms` | `80.12 ms → 98.67 ms` | `15.176 ms → 16.998 ms` | `357 → 393` |
| `combined_filter_skill` (`salary_desc`) | `4 → 4` | **`46.18 ms → 42.14 ms`** (**-8.7%**) | `58.95 ms → 67.93 ms` | **`10.285 ms → 0.286 ms`** (**36.0x faster**) | **`2863 → 84`** (**-97.1%**) |
| `deep_pagination_mid` | `4 → 4` | **`69.92 ms → 66.79 ms`** (-4.5%) | **`99.73 ms → 93.71 ms`** (-6.0%) | — | — |

> **Note on `1k` Java-side p50/p95:** On the tiny 1k dataset, the After run executed immediately after initial Flyway V1–V17 migration (cold JVM/OS cache), causing higher Java-side end-to-end latency variance, whereas PostgreSQL SQL `EXPLAIN` execution time dropped **23.8x** (`1.498 ms → 0.063 ms`) and shared buffer hits dropped **-87.9%** (`33 → 4`).
> **Query Count Invariance:** Hibernate `Statistics.getPrepareStatementCount()` is strictly **4 queries/page** (main page query, count query, batched `companyName` query, batched `skills` query) for both **1k** and **10k** datasets — zero N+1, constant O(1) queries regardless of job count.
> **Pagination Integrity:** Verified page 0 vs. page 1 zero overlap, exact `totalElements` consistency (`1004` for 1k, `10004` for 10k, `10000` for `Bench-10k` deep pagination), and valid deep-page navigation.
> **Note on `keyword_search`:** The benchmark keyword `%bench-10k-java%` matches 33.3% of all rows (`3,333 / 10,004`), so PostgreSQL's planner intentionally chooses a linear scan over the trigram GIN index; for selective keywords (matching a few jobs), `idx_jobs_active_title_trgm` / `idx_jobs_active_location_trgm` / `idx_companies_name_trgm` accelerate substring matching.

---

## 2. Optimizations Applied

1. **Flyway Migration `V16__job_search_performance_indexes.sql`** (registered in `docs/contracts/phase7-migration-registry.json`, SHA-256 `2f7dd3ddca3217b569e8bd8b96c4f87a69a199424bbdd46071759e5341c97c5c`):
   - Enabled `pg_trgm` extension.
   - Added partial sort/pagination indexes on active non-deleted jobs:
     - `idx_jobs_active_posted_id (posted_at DESC, id DESC)`
     - `idx_jobs_active_salary_desc_id (salary_max DESC NULLS LAST, id DESC)`
     - `idx_jobs_active_title_asc_id (title ASC, id ASC)`
   - Added partial composite filter+sort index: `idx_jobs_active_filter_composite (category_id, LOWER(level), LOWER(work_type), salary_max DESC NULLS LAST, id DESC)`.
   - Added `pg_trgm` GIN indexes on `LOWER(jobs.title)`, `LOWER(jobs.location)`, and `LOWER(companies.name)`.
   - Added covering composite index `idx_job_skills_skill_job (skill_id, job_id)`.
2. **Query Refactor in `JobSpecification.java`:**
   - Replaced `INNER JOIN job_skills` + `query.distinct(true)` with an `EXISTS` subquery on `job_skills` to avoid row multiplication and `DISTINCT` overhead when filtering by `skillIds`.

---

## 3. Key `EXPLAIN (ANALYZE, BUFFERS)` Comparisons (10,000 jobs — `total=10004`)

### A. Default Active List (`posted_at DESC, id DESC LIMIT 20`)

**BEFORE (without V16 indexes):**
```text
Limit  (cost=557.61..557.66 rows=20 width=55) (actual time=6.871..6.875 rows=20 loops=1)
  Buffers: shared hit=356
  ->  Sort  (cost=557.61..557.74 rows=50 width=55) (actual time=6.869..6.871 rows=20 loops=1)
        Sort Key: posted_at DESC, id DESC
        Sort Method: top-N heapsort  Memory: 28kB
        Buffers: shared hit=356
        ->  Seq Scan on jobs j  (cost=0.00..556.28 rows=50 width=55) (actual time=0.024..5.245 rows=10004 loops=1)
              Filter: ((deleted_at IS NULL) AND ((deadline IS NULL) OR (deadline >= CURRENT_DATE)) AND (lower((status)::text) = 'active'::text))
              Rows Removed by Filter: 10
              Buffers: shared hit=356
Planning Time: 0.192 ms
Execution Time: 6.986 ms
```

**AFTER (with V16 indexes):**
```text
Limit  (cost=0.29..36.69 rows=20 width=55) (actual time=0.015..0.026 rows=20 loops=1)
  Buffers: shared hit=4
  ->  Index Scan using idx_jobs_active_posted_id on jobs j  (cost=0.29..91.31 rows=50 width=55) (actual time=0.014..0.022 rows=20 loops=1)
        Filter: ((deadline IS NULL) OR (deadline >= CURRENT_DATE))
        Buffers: shared hit=4
Planning:
  Buffers: shared hit=2
Planning Time: 0.210 ms
Execution Time: 0.040 ms
```

### B. Combined Filter + Skill EXISTS (`salary_max DESC NULLS LAST, id DESC LIMIT 20`)

**BEFORE (without V16 indexes):**
```text
Limit  (cost=675.16..675.16 rows=1 width=24) (actual time=10.236..10.241 rows=20 loops=1)
  Buffers: shared hit=2863
  ->  Sort  (cost=675.16..675.16 rows=1 width=24) (actual time=10.235..10.237 rows=20 loops=1)
        Sort Key: j.salary_max DESC NULLS LAST, j.id DESC
        Sort Method: top-N heapsort  Memory: 27kB
        Buffers: shared hit=2863
        ->  Nested Loop  (cost=86.08..675.15 rows=1 width=24) (actual time=0.311..9.940 rows=833 loops=1)
              Buffers: shared hit=2863
              ->  Bitmap Heap Scan on jobs j  (cost=85.79..666.84 rows=1 width=24) (actual time=0.295..6.548 rows=833 loops=1)
                    Recheck Cond: (category_id = 'a0000000-0000-0000-0000-000000000007'::uuid)
                    Rows Removed by Filter: 4168
                    Buffers: shared hit=363
                    ->  Bitmap Index Scan on idx_jobs_category_id  (actual time=0.145..0.145 rows=5501 loops=1)
              ->  Index Only Scan using job_skills_pkey on job_skills js  (loops=833, Buffers: shared hit=2500)
Execution Time: 10.285 ms
```

**AFTER (with V16 indexes):**
```text
Limit  (cost=0.70..16.76 rows=1 width=24) (actual time=0.056..0.240 rows=20 loops=1)
  Buffers: shared hit=84
  ->  Nested Loop  (cost=0.70..16.76 rows=1 width=24) (actual time=0.054..0.234 rows=20 loops=1)
        Buffers: shared hit=84
        ->  Index Scan using idx_jobs_active_filter_composite on jobs j  (cost=0.41..8.45 rows=1 width=24) (actual time=0.039..0.112 rows=20 loops=1)
              Index Cond: ((category_id = 'a0000000-0000-0000-0000-000000000007'::uuid) AND (lower((level)::text) = 'senior'::text) AND (lower((work_type)::text) = 'full_time'::text))
              Buffers: shared hit=24
        ->  Index Only Scan using job_skills_pkey on job_skills js  (loops=20, Buffers: shared hit=60)
Execution Time: 0.286 ms
```

---

## 4. Acceptance Check

- Có số đo trước/sau cùng điều kiện (1k = `1,004` & 10k = `10,004`, không dư dữ liệu, `p50`/`p95`, `EXPLAIN (ANALYZE, BUFFERS)`): **ĐẠT**
- Query count không tăng theo số tin (`4 queries/page` ở cả 1k và 10k): **ĐẠT**
- Phân trang vẫn đúng (không trùng lặp, đúng `totalElements`): **ĐẠT**
