# Phiếu Tự Kiểm Thử (Self-Test) — P7 Matching FE (Việt Khang)

- **Phạm vi:** `P7-01`, `P7-07`, `P7-29`
- **Nhánh:** `feat/p7-viet-khang-matching-fe` (base `origin/main` @ `f38b882`)
- **Trạng thái nghiệm thu:** Đã triển khai/tự kiểm thử ở tầng Unit/Component/Build/Contract; phần Live HTTP & Browser E2E trên revision mới đang **NOT_RUN / BLOCKED** do Docker Desktop daemon chưa chạy.

## 1. Ma trận Requirement → Implementation → Testcase → Evidence

| Nhóm ca | Yêu cầu P7 | Implementation | Testcase / Lệnh | Kết quả |
|---|---|---|---|---|
| **A. Mapping / Schema** | True `0`, `null`, empty, legacy thiếu metadata, malformed payload, sai `applicationId` | `matchingResult.contract.js`, `rankingMapper.js` | `matching-contract.test.js` (`23`), `test_matching_contract.py --java-artifacts` (`TC-C01`..`TC-C04`) | **PASS** |
| **B. UI & Breakdown** | Trạng thái loading/pending/processing/completed/failed/error; breakdown nghiệp vụ; `FAILED` theo dữ liệu thực tế | `MatchingResultPanel.jsx` | `matching-result.test.jsx` (`17`) | **PASS** |
| **C. Race / Session** | Đổi application/job giữa request, response về trễ, đóng/unmount, 401/403 không giữ kết quả cũ | `MatchingResultPanel.jsx`, `RankingView.jsx` (`AbortController` + `rankingSeqRef`) | `matching-result.test.jsx`, `ranking.test.jsx` (`23`), `matching-http.test.js` (`9`) | **PASS** |
| **D. Retry & Uncertain POST** | Double-click, POST lỗi/409, đọc GET trước retry, `retryAfter`, reset budget khi POST hợp lệ | `MatchingResultPanel.jsx`, `apiApplicationService.js` | `matching-result.test.jsx`, `matching-http.test.js` | **PASS** |
| **E. Provenance** | Tách scoring vs embedding, chỉ có `scoring_source` giữ `UNKNOWN`, badge wrap trên màn hẹp | `matchingProvenance.js`, `MatchingResultPanel.jsx`, `RankingView.jsx` | `matching-provenance.test.js` (`22`) | **PASS** |
| **F. Integration (Candidate & Recruiter)** | Candidate `ApiApplications` gắn `MatchingResultPanel` theo `applicationId`; Recruiter hoàn tất làm mới list & `RankingView` từ API | `ApiApplications.jsx`, `EmployerPortal.jsx`, `RankingView.jsx` | `candidate-api-flow.test.jsx` (`7`), `ranking.test.jsx` (`23`) | **PASS** |
| **G. Browser E2E (390/768/1366, PDF/DOCX VI/EN)** | Chạy `VITE_DATA_SOURCE=api` trên Compose thật | Stack Compose test | `run_browser_e2e.py` (chưa chạy trên `f38b882` + P7) | **NOT_RUN (BLOCKED)** |
| **H. Runtime Trace (Worker → DB → API → UI)** | Đối chiếu cùng `applicationId`, `cvVersionId`, `processingJobId` trên Compose thật | `run_matching_live_suite.ps1` | `test_matching_live.py` (chưa chạy trên `f38b882` + P7) | **NOT_RUN (BLOCKED)** |

## 2. Lệnh kiểm thử đã chạy và Exit Code thực tế

| Lệnh | Môi trường | Kết quả | Exit Code |
|---|---|---|---|
| `cd frontend && npm run lint` | Node v24.15.0 / oxlint | `Found 84 warnings and 0 errors` (197 files; toàn bộ 84 warnings là baseline sẵn có, 0 warning mới) | `0` |
| `cd frontend && npm test` | Vitest v5.0.5 / jsdom | `Test Files 33 passed (33)`, `Tests 262 passed (262)` | `0` |
| `cd frontend && npm run build` | Vite v8.3.4 | `✓ 495 modules transformed`, `✓ built in 1.98s` | `0` |
| `cd backend && ./mvnw.cmd test "-Dtest=MatchScoreContractTest"` | Java 21.0.11 / Maven Wrapper | `Tests run: 2, Failures: 0, Errors: 0` | `0` |
| `python scripts/contract-tests/test_matching_contract.py --java-artifacts` | Python 3.12.10 / jsonschema 4.26.0 | `PASS TC-C01..TC-C04` | `0` |
| `docker info` / `Get-Service com.docker.service` | Windows Docker Desktop (`desktop-linux`) | `com.docker.service` `Stopped`; lỗi `open //./pipe/dockerDesktopLinuxEngine` | `1` |

## 3. Blocker môi trường & bước chạy lại khi bật Docker Desktop

- **Nguyên nhân:** `com.docker.service` đang `Stopped` và Linux engine (`npipe:////./pipe/dockerDesktopLinuxEngine`) chưa sẵn sàng từ shell không có quyền quản trị, nên chưa dựng được stack Compose test (`database` + `ai-worker` + `backend` + `frontend`) để chạy Live HTTP (`TC-L01`..`TC-L11`) và Browser E2E trên commit P7 mới.
- **Thao tác cần làm trước khi chạy lại:** Mở **Docker Desktop** trên Windows qua GUI và chờ trạng thái **Engine running** (`docker info` exit code `0`).
- **Lệnh chạy lại trên máy có Docker Desktop đang bật (dùng project/env/port cô lập):**
  1. `.\scripts\contract-tests\run_matching_live_suite.ps1 -ProjectName "matchajob-p7-test" -EnvFile ".env" -BaseUrl "http://127.0.0.1:18081/api" -FailureBaseUrl "http://127.0.0.1:18082/api" -OutDir "docs\qa\p7-viet-khang-matching-fe\live-evidence"`
  2. Sau khi script tự khôi phục `backend`/`frontend` từ `compose.yaml` (bật lại CV scheduler), chạy Browser E2E trên `http://localhost:15173` (`VITE_DATA_SOURCE=api`) cho cả Candidate (`ApiApplications` → Chi tiết & lịch sử) và Recruiter (`CandidatesView` + `RankingView`) ở viewport `390`, `768`, `1366` px với PDF/DOCX tiếng Việt & tiếng Anh.
