# P8-17 — Job Search Performance Benchmark (1k & 10k) & EXPLAIN Report

- **Branch:** `feat/p8-16-17-18-job-search-billing`
- **Baseline commit (Before):** `8b8db96` (`main`, Flyway V1–V15)
- **Optimized migration (After):** `V16__job_search_performance_indexes.sql` + `JobSpecification.java` (`EXISTS` skill subquery)
- **Environment:** Local Docker `pgvector/pgvector:pg16` (PostgreSQL 16.15), low-load single-node, `pageSize=20`, `warmup=5`, `samples=30`
- **Benchmark harness:** `backend/src/test/java/com/matchajob/api/recruitment/service/JobSearchExplainBenchmarkIT.java`

---

## 1. Before vs. After Summary (Same Dataset & Conditions)

### Dataset = 1,000 jobs (`total=1004` active with baseline seed)

| Scenario | Queries/Page (Before → After) | p50 Before → After | p95 Before → After | SQL EXPLAIN Execution Time (Before → After) | Shared Buffers Hit (Before → After) |
|---|---|---|---|---|---|
| `default_list` (`postedAt_desc`) | `4 → 4` | `23.97 ms → 24.71 ms` | `40.86 ms → 42.33 ms` | **`0.833 ms → 0.040 ms`** (**20.8x faster**) | **`33 → 4`** (-87.9%) |
| `keyword_search` (`title_asc`) | `4 → 4` | `25.01 ms → 25.73 ms` | `34.09 ms → 39.18 ms` | `1.367 ms → 1.778 ms` | `34 → 41` |
| `combined_filter_skill` (`salary_desc`) | `4 → 4` | `22.95 ms → 26.77 ms` | `29.27 ms → 42.11 ms` | **`0.646 ms → 0.135 ms`** (**4.8x faster**) | **`283 → 83`** (-70.7%) |
| `deep_pagination_mid` | `4 → 4` | `19.94 ms → 26.94 ms` | `28.92 ms → 34.90 ms` | — | — |

### Dataset = 10,000 jobs (`total=11004` active with baseline seed)

| Scenario | Queries/Page (Before → After) | p50 Before → After | p95 Before → After | SQL EXPLAIN Execution Time (Before → After) | Shared Buffers Hit (Before → After) |
|---|---|---|---|---|---|
| `default_list` (`postedAt_desc`) | `4 → 4` | **`34.02 ms → 17.13 ms`** (**-49.6%**) | **`41.37 ms → 20.02 ms`** (**-51.6%**) | **`8.753 ms → 0.040 ms`** (**218x faster**) | **`356 → 18`** (**-94.9%**) |
| `keyword_search` (`title_asc`) | `4 → 4` | `41.53 ms → 43.98 ms` | `54.09 ms → 56.60 ms` | `14.976 ms → 12.804 ms` (-14.5%) | `357 → 1865` |
| `combined_filter_skill` (`salary_desc`) | `4 → 4` | **`30.29 ms → 23.36 ms`** (**-22.9%**) | **`34.96 ms → 31.56 ms`** (**-9.7%**) | **`6.931 ms → 0.128 ms`** (**54.1x faster**) | **`3110 → 84`** (**-97.3%**) |
| `deep_pagination_mid` | `4 → 4` | **`49.04 ms → 44.10 ms`** (-10.1%) | **`69.13 ms → 49.05 ms`** (**-29.0%**) | — | — |

> **Query Count Invariance:** Hibernate `Statistics.getPrepareStatementCount()` is strictly **4 queries/page** (main page query, count query, batched `companyName` query, batched `skills` query) for both **1k** and **10k** datasets — zero N+1, constant O(1) queries regardless of job count.
> **Pagination Integrity:** Verified page 0 vs. page 1 zero overlap, exact `totalElements` consistency, and valid deep-page navigation.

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

## 3. Key `EXPLAIN (ANALYZE, BUFFERS)` Comparisons (10,000 jobs)

### A. Default Active List (`posted_at DESC, id DESC LIMIT 20`)

**BEFORE (V15):**
```text
Limit  (cost=577.74..577.79 rows=20 width=55) (actual time=8.713..8.717 rows=20 loops=1)
  Buffers: shared hit=356
  ->  Sort  (cost=577.74..577.88 rows=55 width=55) (actual time=8.711..8.713 rows=20 loops=1)
        Sort Key: posted_at DESC, id DESC
        Sort Method: top-N heapsort  Memory: 28kB
        ->  Seq Scan on jobs j  (cost=0.00..576.28 rows=55 width=55) (actual time=0.025..6.541 rows=11004 loops=1)
              Filter: ((deleted_at IS NULL) AND ((deadline IS NULL) OR (deadline >= CURRENT_DATE)) AND (lower((status)::text) = 'active'::text))
              Rows Removed by Filter: 10
Execution Time: 8.753 ms
```

**AFTER (V16):**
```text
Limit  (cost=0.29..36.86 rows=20 width=55) (actual time=0.014..0.028 rows=20 loops=1)
  Buffers: shared hit=18
  ->  Index Scan using idx_jobs_active_posted_id on jobs j  (cost=0.29..100.86 rows=55 width=55) (actual time=0.013..0.025 rows=20 loops=1)
        Filter: ((deadline IS NULL) OR (deadline >= CURRENT_DATE))
        Buffers: shared hit=18
Execution Time: 0.040 ms
```

### B. Combined Filter + Skill EXISTS (`salary_max DESC NULLS LAST, id DESC LIMIT 20`)

**BEFORE (V15):**
```text
Limit  (cost=681.41..681.41 rows=1 width=24) (actual time=6.899..6.903 rows=20 loops=1)
  Buffers: shared hit=3110
  ->  Sort  (cost=681.41..681.41 rows=1 width=24) (actual time=6.898..6.900 rows=20 loops=1)
        Sort Key: j.salary_max DESC NULLS LAST, j.id DESC
        ->  Nested Loop  (actual time=0.196..6.712 rows=916 loops=1)
              ->  Bitmap Heap Scan on jobs j  (actual time=0.187..4.541 rows=916 loops=1)
                    Recheck Cond: (category_id = '...')
                    Rows Removed by Filter: 4585
                    ->  Bitmap Index Scan on idx_jobs_category_id  (actual time=0.128..0.128 rows=5501 loops=1)
              ->  Index Only Scan using job_skills_pkey on job_skills js  (loops=916, Buffers: shared hit=2748)
Execution Time: 6.931 ms
```

**AFTER (V16):**
```text
Limit  (cost=0.70..16.76 rows=1 width=24) (actual time=0.027..0.107 rows=20 loops=1)
  Buffers: shared hit=84
  ->  Nested Loop  (cost=0.70..16.76 rows=1 width=24) (actual time=0.026..0.105 rows=20 loops=1)
        Buffers: shared hit=84
        ->  Index Scan using idx_jobs_active_filter_composite on jobs j  (actual time=0.019..0.046 rows=20 loops=1)
              Index Cond: ((category_id = '...') AND (lower((level)::text) = 'senior'::text) AND (lower((work_type)::text) = 'full_time'::text))
              Buffers: shared hit=23
        ->  Index Only Scan using job_skills_pkey on job_skills js  (loops=20, Buffers: shared hit=61)
Execution Time: 0.128 ms
```

---

## 4. Acceptance Check

- Có số đo trước/sau cùng điều kiện (1k & 10k, `p50`/`p95`, `EXPLAIN (ANALYZE, BUFFERS)`): **ĐẠT**
- Query count không tăng theo số tin (`4 queries/page` ở cả 1k và 10k): **ĐẠT**
- Phân trang vẫn đúng (không trùng lặp, đúng `totalElements`): **ĐẠT**
