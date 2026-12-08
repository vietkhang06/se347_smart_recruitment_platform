# Phiếu Tự Kiểm Thử (Self-Test) — P7 Matching FE (Việt Khang)

- **Phạm vi:** `P7-01`, `P7-07`, `P7-29`
- **Nhánh:** `feat/p7-viet-khang-matching-fe` (base `origin/main` @ `f38b882`)
- **Trạng thái nghiệm thu:** Đã hoàn tất kiểm thử Unit/Component/Build/Contract, Runner-Harness, **Live HTTP (`TC-L01`..`TC-L11` PASS)** và **Browser E2E (`15174` / `18083`, `390`/`768`/`1366`, PDF/DOCX VI–EN PASS)** trên commit `0d1325d`; chờ kiểm chéo liên module trên RC.

## 1. Ma trận Requirement → Implementation → Testcase → Evidence

| Nhóm ca | Yêu cầu P7 | Implementation | Testcase / Lệnh | Kết quả |
|---|---|---|---|---|
| **A. Mapping / Schema** | True `0`, `null`, empty, legacy thiếu metadata, malformed payload, sai `applicationId` | `matchingResult.contract.js`, `rankingMapper.js` | `matching-contract.test.js` (`23`), `test_matching_contract.py --java-artifacts` (`TC-C01`..`TC-C04`) | **PASS** |
| **B. UI & Breakdown** | Trạng thái loading/pending/processing/completed/failed/error; breakdown nghiệp vụ; `FAILED` theo dữ liệu thực tế | `MatchingResultPanel.jsx` | Unit/Component: `matching-result.test.jsx` (`18`); Live HTTP: `TC-L03`/`L04`/`L10`/`L11`; Browser E2E: `COMPLETED` + breakdown (`80/100`, `62/100`) **PASS** (`PENDING`/`FAILED`/`Retry` UI trên Browser: **NOT_RUN**, đã phủ ở Component + Live HTTP) | **PASS** (Unit/Live) / **Partial** (Browser) |
| **C. Race / Session** | Đổi application/job giữa request, response về trễ, đóng/unmount, 401/403 không giữ kết quả cũ | `MatchingResultPanel.jsx`, `RankingView.jsx` (`AbortController` + `rankingSeqRef`) | Unit/Component: `matching-result.test.jsx`, `ranking.test.jsx` (`23`), `matching-http.test.js` (`9`); Live HTTP: `TC-L07`/`L08`; Browser E2E: đổi đơn `80 -> 62` & đổi tài khoản Candidate -> Recruiter **PASS** (`401`/`403` & slow-network race trên Browser: **NOT_RUN**) | **PASS** (Unit/Live) / **Partial** (Browser) |
| **D. Retry & Uncertain POST** | Double-click, POST lỗi/409, đọc GET trước retry, `retryAfter`, reset budget khi POST hợp lệ | `MatchingResultPanel.jsx`, `apiApplicationService.js` | Unit/Component: `matching-result.test.jsx`, `matching-http.test.js`; Live HTTP: `TC-L05`/`L11` (idempotent POST + 3-attempt backoff); Browser E2E: **NOT_RUN** (đã phủ ở Component + Live HTTP) | **PASS** (Unit/Live) |
| **E. Provenance** | Tách scoring vs embedding, chỉ có `scoring_source` giữ `UNKNOWN` và vẫn hiển thị `Chấm điểm: ...`, badge wrap trên màn hẹp | `matchingProvenance.js`, `MatchingResultPanel.jsx`, `RankingView.jsx` | Unit/Component: `matching-provenance.test.js` (`22`), `matching-result.test.jsx` (`18`); Browser E2E: `deterministic_rule_engine` + `fallback` wrap tại `390`/`768`/`1366` **PASS** (`scoring_source`-only trên Browser: **NOT_RUN**, đã phủ ở Component) | **PASS** (Unit/Live) / **Partial** (Browser) |
| **F. Integration (Candidate & Recruiter)** | Candidate `ApiApplications` gắn `MatchingResultPanel` theo `applicationId`; Recruiter hoàn tất làm mới list & `RankingView` từ API; runner bọc toàn bộ vòng đời Pha 1 + Pha 2 | `ApiApplications.jsx`, `EmployerPortal.jsx`, `RankingView.jsx`, `run_matching_live_suite.ps1` | `candidate-api-flow.test.jsx` (`7`), `ranking.test.jsx` (`23`), `test_live_suite_runner.ps1` (`4/4` harness) | **PASS** |
| **G. Browser E2E (390/768/1366, PDF/DOCX VI/EN)** | Chạy `VITE_DATA_SOURCE=api` trên Compose thật | Stack `matchajob-p7-test` (`http://localhost:15174` → `18083`) | Playwright Chromium headless (`browser-e2e-report.json`, 8 ảnh `390`/`768`/`1366`, `0` console/page errors, `0` overflow) | **PASS** (`0d1325d`) |
| **H. Runtime Trace (Worker → DB → API → UI)** | Đối chiếu cùng `applicationId`, `cvVersionId`, `processingJobId` trên Compose thật | `run_matching_live_suite.ps1` + Postgres `match_results`/`processing_jobs` | `TC-L01`..`TC-L11` (`live-evidence/summary.json`), `runner-status.json` (`restored: true`), trace `app_a1`/`app_a2`/`app_b1` | **PASS** (`0d1325d`) |

## 2. Lệnh kiểm thử đã chạy và Exit Code thực tế

| Lệnh | Loại kiểm chứng | Kết quả | Exit Code |
|---|---|---|---|
| `cd frontend && npm run lint` | Automated | `Found 85 warnings and 0 errors` (198 files; 0 error) | `0` |
| `cd frontend && npm test` | Automated | `Test Files 34 passed (34)`, `Tests 268 passed (268)` (gồm `employer-portal-matching.test.jsx`, `AbortSignal` ở `matching-http.test.js` & `ranking.test.jsx`, numeric `0`/failed message ở `matching-result.test.jsx`) | `0` |
| `cd frontend && npm run build` | Automated | `✓ 495 modules transformed`, `✓ built in 1.31s` | `0` |
| `cd backend && ./mvnw.cmd test "-Dtest=MatchScoreContractTest"` | Automated | `Tests run: 2, Failures: 0, Errors: 0` | `0` |
| `python scripts/contract-tests/test_matching_contract.py --java-artifacts` | Automated | `PASS TC-C01..TC-C04` | `0` |
| `.\scripts\contract-tests\test_live_suite_runner.ps1` | Runner-Harness (Orchestration only) | `PASS H1..H5` + kiểm tra UTF-8 không BOM (`bytes[0..2] != EF BB BF`) & parse JSON bằng Python/Node | `0` |
| `.\scripts\contract-tests\run_matching_live_suite.ps1 -ProjectName "matchajob-p7-test" -EnvFile ".env.p7-test.local" -BaseUrl "http://127.0.0.1:18083/api" -FailureBaseUrl "http://127.0.0.1:18084/api" -OutDir "docs\qa\p7-viet-khang-matching-fe\live-evidence"` | Runtime Live HTTP (`0d1325d`; `runner-status.json` đã bỏ BOM) | `TC-L01`..`TC-L11`: **11/11 PASS**; `runner-status.json`: `mainError: null`, `cleanupErrors: []`, `restored: true`; `MATCHAJOB_CV_PROCESSING_ENABLED=true` | `0` |
| Playwright Browser E2E (`http://localhost:15174`, `VITE_DATA_SOURCE=api`) | Runtime Browser E2E (re-run trên frontend sau sửa review) | Candidate (`80` DOCX -> switch app `62`), Recruiter (`#1 80%` -> `#2 51%` PDF), `CandidateDetailModal` (`redundantRefetchesOnModalOpen: 0`), `390`/`768`/`1366` `overflow: false`, `0` console/page errors | `0` |

## 3. Chứng cứ Runtime Trace (Worker → DB → API → UI) trên `0d1325d`

- **Chẩn đoán Docker Desktop trước khi chạy:** `docker desktop start` thoát sau 11s khiến job object của `run_command` kết thúc các tiến trình con (`Docker Desktop.exe`, `com.docker.backend.exe`). Khi giữ `docker desktop start` trong tác vụ nền `IsDaemon: true`, `docker desktop status` đạt `running` và `docker --context desktop-linux info` thành công (`Server=29.5.3`). Do `matchajob-p602-test` đang chiếm `15173`/`18081`, `.env.p7-test.local` (gitignored) sử dụng cổng tách biệt `15174`/`18083`/`18084`.
- **Trace thực tế (Worker → DB `match_results`/`processing_jobs` → API `18083` → UI `15174`):**
  - **Candidate A (DOCX VI–EN `cv_vi_en_an.docx`, `cvVersionId=2cd7e2bb-cd46-4b92-a4f8-1eeb5eb8eb96`):**
    - Job 1 (`f5579f1b-eaf4-471f-a0ac-60230f1623db`): `applicationId=7e3ae68f-9c0a-4e49-9f5f-f37ad9738551`, `processingJobId=bc1c070f-9f44-4887-b077-117e087ecc67` (`COMPLETED`) → DB `overall_score=80, skills_score=100, experience_score=100` → UI Candidate & Recruiter (`#1 Top Match`) hiển thị `80/100` (`80%`).
    - Job 2 (`09da2307-0a59-4633-917c-105e7b8f2dd9`): `applicationId=dec728a5-a038-40af-9a72-0b4630502aa1`, `processingJobId=83a760a5-e2c4-49fb-b94f-1f914d5be191` (`COMPLETED`) → DB `overall_score=62, skills_score=50, experience_score=100` → UI Candidate khi chuyển đơn cập nhật sang `62/100` (không giữ `80`).
  - **Candidate B (PDF VI–EN `cv_vi_en_binh.pdf`, `cvVersionId=ce4c247e-8afa-4fb3-9869-4f6d4ad12a18`):**
    - Job 1: `applicationId=65b1a951-45ab-4e07-babf-39d8bdfe6f32`, `processingJobId=0a6d8c72-18b5-476a-acca-64fac310075b` (`COMPLETED`) → DB `overall_score=51, skills_score=40, experience_score=67` → UI Recruiter (`#2 Á quân`) hiển thị `51%` đứng sau `80%`.
- **Thư mục bằng chứng:** `docs/qa/p7-viet-khang-matching-fe/live-evidence/` và `docs/qa/p7-viet-khang-matching-fe/browser-evidence/`.
- **Câu hỏi policy chờ xác nhận (owner: Khải Vạn / `Zelrious`):** Theo `matching-result.schema.json` và `application-matching.md`, `breakdown` công khai hiện chứa `shortlist_threshold`, `review_threshold` và chi tiết raw. Cần Khải Vạn xác nhận Candidate có được phép xem `Ngưỡng shortlist`, `Ngưỡng review` và khối `Xem dữ liệu chi tiết từ API` trên `ApiApplications` hay cần ẩn theo vai trò ở đợt sau (**Chờ xác nhận** — chưa tự thay đổi nghiệp vụ).
