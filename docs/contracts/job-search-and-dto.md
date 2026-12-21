# Job Search, List/Detail DTO & Vietnamese Experience Label Contract (P8-18)

## 1. Endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/jobs` | Public | Search, filter, sort, and paginate **active non-expired** jobs (`status = 'active'`, `deleted_at IS NULL`, `deadline IS NULL OR deadline >= today_VN`). |
| `GET` | `/api/v1/jobs/{id}` | Public for `active`; Auth + Ownership/Admin for non-active | Fetch full job detail by UUID. |

---

## 2. Query Parameters (`GET /api/v1/jobs`)

| Parameter | Type | Default | Behavior |
|---|---|---|---|
| `keyword` | `string` | — | Case-insensitive substring match against `jobs.title`, `jobs.location`, or `companies.name`. |
| `categoryId` | `UUID` | — | Exact match on `jobs.category_id`. |
| `level` | `string` | — | Case-insensitive match (`intern`, `fresher`, `junior`, `middle`, `senior`, `lead`, `director`). |
| `workType` | `string` | — | Case-insensitive match (`full_time`, `part_time`, `hybrid`, `remote`, `contract`). |
| `location` | `string` | — | Case-insensitive substring match on `jobs.location`. |
| `salaryMin` | `long` | — | Matches jobs where `salary_max >= salaryMin OR salary_min >= salaryMin`. |
| `salaryMax` | `long` | — | Matches jobs where `salary_min <= salaryMax`. |
| `skillIds` | `List<UUID>` | — | Matches jobs having at least one skill in `skillIds` (implemented via `EXISTS` subquery — no duplicate rows). |
| `sortBy` | `string` | `postedAt_desc` | Deterministic sort with `id` tie-breaker (see table below). |
| `page` | `int` | `0` | 0-indexed page number (`< 0` clamped to `0`). |
| `size` | `int` | `10` | Page size (`<= 0` defaults to `10`; max `50`). |

### Deterministic Sort Contract (`sortBy`)

| `sortBy` value | SQL Ordering | Notes |
|---|---|---|
| `null` / `new` / `postedAt_desc` | `posted_at DESC, id DESC` | Default public listing order. |
| `salary_desc` | `salary_max DESC NULLS LAST, id DESC` | Negotiable jobs (`salary_max IS NULL`) appear after explicit salary jobs. |
| `title_asc` | `title ASC, id ASC` | Alphabetical title order. |
| Other | `created_at DESC, id DESC` | Deterministic fallback with `id` tie-breaker. |

> Every sort order includes `id` as a final tie-breaker so multi-page pagination never produces duplicate or skipped jobs across pages.

---

## 3. List & Detail DTO Consistency (`JobSummaryResponse` / `JobDetailResponse`)

- `companyName`: Always resolved from `companies.name` via `jobs.company_id` in both `GET /v1/jobs` (batched query, zero N+1) and `GET /v1/jobs/{id}`.
- `skills`: List returns `List<String>` (skill names sorted alphabetically, batched); Detail returns `List<JobSkillDetail>` (`skillId`, `skillName`, `isRequired`).
- `status`: Canonical lowercase enum (`draft`, `pending`, `active`, `paused`, `closed`).
- `experience`: Always normalized to canonical Vietnamese display labels (see Section 4).

---

## 4. Canonical Vietnamese Experience Label Contract (`experience`)

Backend normalizes `experience` via `ExperienceLabelNormalizer` on both write (`createJob`/`updateJob`) and read (`JobSummaryResponse`/`JobDetailResponse`) so Frontend can render `dto.experience` directly in Vietnamese without English leakage.

| Raw / Legacy Input Variants | Canonical Vietnamese Output (`dto.experience`) |
|---|---|
| `No experience required`, `no experience`, `none`, `0`, `Không yêu cầu`, `Không yêu cầu kinh nghiệm` | `Không yêu cầu` |
| `0-1 years`, `0-1 year`, `< 1 year`, `under 1 year`, `0-1 năm`, `Dưới 1 năm` | `Dưới 1 năm` |
| `1-2 years`, `1-2 năm` | `1-2 năm` |
| `1-3 years`, `1-3 năm` | `1-3 năm` |
| `2-3 years`, `2-3 năm` | `2-3 năm` |
| `2-4 years`, `2–4 năm`, `2-4 năm` | `2-4 năm` |
| `3-5 years`, `3-5 năm` | `3-5 năm` |
| `5+ years`, `over 5 years`, `> 5 years`, `5+ năm`, `Trên 5 năm` | `Trên 5 năm` |
| `<N> years` / `<N> năm` (e.g. `3 years`) | `<N> năm` (e.g. `3 năm`) |
| `null` or blank | `null` |

---

## 5. Draft & Non-Active Job Visibility Rules

| Caller | `GET /api/v1/jobs` (Public Search) | `GET /api/v1/jobs/{draftOrNonActiveId}` |
|---|---|---|
| Anonymous | Excluded (only `active` non-expired) | `401 Unauthorized` |
| `CANDIDATE` | Excluded | `403 Forbidden` |
| `EMPLOYER` (different company) | Excluded | `403 Forbidden` |
| `EMPLOYER` (owning company) | Excluded (use `/api/v1/employer/jobs`) | `200 OK` |
| `ADMIN` | Excluded | `200 OK` |
