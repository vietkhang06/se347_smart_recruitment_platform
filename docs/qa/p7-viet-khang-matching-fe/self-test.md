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
| **E. Provenance** | Tách scoring vs embedding, chỉ có `scoring_source` giữ `UNKNOWN` và vẫn hiển thị `Chấm điểm: ...`, badge wrap trên màn hẹp | `matchingProvenance.js`, `MatchingResultPanel.jsx`, `RankingView.jsx` | `matching-provenance.test.js` (`22`), `matching-result.test.jsx` (`18`) | **PASS** |
| **F. Integration (Candidate & Recruiter)** | Candidate `ApiApplications` gắn `MatchingResultPanel` theo `applicationId`; Recruiter hoàn tất làm mới list & `RankingView` từ API; runner bọc toàn bộ vòng đời Pha 1 + Pha 2 | `ApiApplications.jsx`, `EmployerPortal.jsx`, `RankingView.jsx`, `run_matching_live_suite.ps1` | `candidate-api-flow.test.jsx` (`7`), `ranking.test.jsx` (`23`), `test_live_suite_runner.ps1` (`4/4` harness) | **PASS** |
| **G. Browser E2E (390/768/1366, PDF/DOCX VI/EN)** | Chạy `VITE_DATA_SOURCE=api` trên Compose thật | Stack Compose test | `run_browser_e2e.py` (chưa chạy trên nhánh P7) | **NOT_RUN (BLOCKED)** |
| **H. Runtime Trace (Worker → DB → API → UI)** | Đối chiếu cùng `applicationId`, `cvVersionId`, `processingJobId` trên Compose thật | `run_matching_live_suite.ps1` | `test_matching_live.py` (chưa chạy trên nhánh P7) | **NOT_RUN (BLOCKED)** |

## 2. Lệnh kiểm thử đã chạy và Exit Code thực tế

| Lệnh | Loại kiểm chứng | Kết quả | Exit Code |
|---|---|---|---|
| `cd frontend && npm run lint` | Automated | `Found 84 warnings and 0 errors` (197 files; 84 warnings là baseline, 0 warning mới) | `0` |
| `cd frontend && npm test` | Automated | `Test Files 33 passed (33)`, `Tests 263 passed (263)` | `0` |
| `cd frontend && npm run build` | Automated | `✓ 495 modules transformed`, `✓ built in 1.99s` | `0` |
| `cd backend && ./mvnw.cmd test "-Dtest=MatchScoreContractTest"` | Automated | `Tests run: 2, Failures: 0, Errors: 0` | `0` |
| `python scripts/contract-tests/test_matching_contract.py --java-artifacts` | Automated | `PASS TC-C01..TC-C04` | `0` |
| `.\scripts\contract-tests\test_live_suite_runner.ps1` | Runner-Harness (Orchestration only) | `PASS H1..H4` (Phase 1 readiness fail, Happy fail, Phase 2 fail, Restore fail) | `0` |
| `docker --context desktop-linux info` / `wsl --list --verbose` | Runtime Infra Check | `Ubuntu` & `docker-desktop` `Stopped`; `open //./pipe/dockerDesktopLinuxEngine` | `1` |

## 3. Blocker môi trường & bước chạy lại khi bật Docker Desktop

- **Chẩn đoán thực tế:** `docker context ls` trỏ `desktop-linux *` (`npipe:////./pipe/dockerDesktopLinuxEngine`); `wsl --list --verbose` báo `Ubuntu` (`Stopped`, WSL 2) và `docker-desktop` (`Stopped`, WSL 2); `com.docker.service` ở trạng thái `Stopped` (`Manual`). Thử `docker desktop start` trả `✓ Starting Docker Desktop` (exit `0`) nhưng kiểm tra lại ngay sau đó thì `docker desktop status` báo `Could not retrieve status. Is Docker Desktop running?`, không có tiến trình `docker` nào đang chạy và `docker --context desktop-linux info` vẫn lỗi `open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified`.
- **Thao tác cần làm trước khi chạy lại:** Mở **Docker Desktop** trên Windows qua GUI, kiểm tra chế độ Linux containers/WSL2 và chờ trạng thái **Engine running** (`docker --context desktop-linux info` exit code `0`).
- **Lệnh chạy lại trên máy có Docker Desktop đang bật (đã đồng bộ cổng trong `.env.p7-test.local`; lưu ý `run_matching_live_suite.ps1` mặc định `BaseUrl=http://localhost:8081/api` và `-EnvFile` không tự cập nhật `BaseUrl`, nên bắt buộc truyền rõ `-BaseUrl` và `-FailureBaseUrl` theo cổng test `18081`/`18082`):**
  1. `.\scripts\contract-tests\run_matching_live_suite.ps1 -ProjectName "matchajob-p7-test" -EnvFile ".env.p7-test.local" -BaseUrl "http://127.0.0.1:18081/api" -FailureBaseUrl "http://127.0.0.1:18082/api" -OutDir "docs\qa\p7-viet-khang-matching-fe\live-evidence"`
  2. Sau khi `runner-status.json` xác nhận `restored: true` và `backend`/`frontend` normal healthy, chạy Browser E2E trên `http://localhost:15173` (`VITE_DATA_SOURCE=api`) cho cả Candidate (`ApiApplications` → Chi tiết & lịch sử) và Recruiter (`CandidatesView` + `RankingView`) ở viewport `390`, `768`, `1366` px với PDF/DOCX tiếng Việt & tiếng Anh.
