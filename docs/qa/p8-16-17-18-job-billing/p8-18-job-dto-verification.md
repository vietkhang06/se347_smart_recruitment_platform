# P8-18 — Job List/Detail DB Consistency, Filtering, Draft Security & Experience Label Contract Report

- **Branch:** `feat/p8-16-17-18-job-search-billing`
- **Owner:** Huỳnh Gia Khang (HGK)
- **API Contract for FE:** `docs/contracts/job-search-and-dto.md`

---

## 1. Changes Implemented

1. **Vietnamese Experience Label Normalization (`ExperienceLabelNormalizer.java`):**
   - Normalized all legacy English values (including `V8__seed_demo_data.sql` rows such as `'No experience required'`, `'0-1 years'`, `'1-2 years'`, `'2-3 years'`, `'2-4 years'`, `'3-5 years'`, `'5+ years'`) to canonical Vietnamese labels (`'Không yêu cầu'`, `'Dưới 1 năm'`, `'1-2 năm'`, `'2-3 năm'`, `'2-4 năm'`, `'3-5 năm'`, `'Trên 5 năm'`).
   - Wired into `JobSummaryResponse.from(...)`, `JobDetailResponse.from(...)`, and `JobService.createJob(...)` / `updateJob(...)`.
2. **Deterministic Sort & `NULLS LAST` (`JobService.java`):**
   - Updated `sortBy=salary_desc` to `Sort.by(Sort.Order.desc("salaryMax").nullsLast(), Sort.Order.desc("id"))` so negotiable jobs (`salaryMax IS NULL`) do not jump ahead of explicit salary jobs and multi-page traversal remains strictly deterministic.

---

## 2. Verification Results

### Unit Tests (`ExperienceLabelNormalizerTest`, `JobServiceTest`, `JobControllerTest`)
- `ExperienceLabelNormalizerTest`: **15/15 PASS**
- `JobServiceTest`: **10/10 PASS**
- `JobControllerTest`: **4/4 PASS**

### Integration Tests (`JobApiDbConsistencyIT` — PostgreSQL 16)

| Test Case | What Was Verified | Result |
|---|---|---|
| `listAndDetailMatchDatabase_companyNameAndVietnameseExperienceAndNoDraftLeak` | Traversed all pages (`size=2`) across `postedAt_desc`, `salary_desc`, and `title_asc`; verified zero duplicate IDs, zero missing active jobs compared to PostgreSQL, non-blank accurate `companyName`, zero draft/non-active rows in public list, and Vietnamese `experience` labels on both list and detail endpoints. | **PASS** |
| `combinedFiltersMatchDatabaseExactly` | Combined `keyword + categoryId + level + workType + location + salaryMin + salaryMax + skillIds + sortBy=salary_desc` against PostgreSQL seeded rows. | **PASS** |
| `draftJobAccessControl_blocksAnonymousAndNonOwner_allowsOwnerAndAdmin` | `GET /v1/jobs/{draftId}` returns `401` for anonymous, `403` for candidate & non-owner employer, and `200` with accurate `companyName` for owning employer & `ADMIN`. | **PASS** |

---

## 3. Acceptance Check

- Dữ liệu list/detail đúng DB (`companyName`, `skills`, `experience`, `status`): **ĐẠT**
- Không lộ bản nháp ở public list và bảo vệ đúng quyền ở detail (`401`/`403`/`200`): **ĐẠT**
- Không trùng hoặc thiếu tin giữa các trang trên mọi kiểu sort: **ĐẠT**
- Chuẩn hóa contract nhãn kinh nghiệm tiếng Việt & cập nhật API contract cho FE: **ĐẠT**
