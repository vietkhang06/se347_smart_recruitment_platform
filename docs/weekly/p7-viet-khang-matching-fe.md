# P7 Weekly Report — Việt Khang (P7-01, P7-07, P7-29)

- **Tuần công việc:** 07/12–13/12/2026 (hạn cá nhân 11/12/2026, 12/12 dự phòng retest liên module)
- **Repository:** `https://github.com/vietkhang06/se347_smart_recruitment_platform.git`
- **Nhánh:** `feat/p7-viet-khang-matching-fe`
- **Base SHA (`origin/main`):** `f38b882` (sau `git pull --ff-only origin main`)
- **Trạng thái kiểm chéo:** Đã triển khai/tự kiểm thử; chờ kiểm chéo trên RC (Nguyễn Thông / Bảo Khanh: portal, Đại Hưng: API/DB/order, Khải Vạn: policy/Worker, Gia Khang: nhận evidence RC).

## 1. Tóm tắt 3 task và thay đổi

| Task | Đã có trước đó | Khoảng trống đã xử lý | File thay đổi |
|---|---|---|---|
| **P7-01** — Matching API service/adapter | `apiApplicationService`, `matchingResult.contract.js`, `rankingMapper.js`, `matchingProvenance.js` | Bổ sung `{ signal }` (`options`) cho `getJobRanking` & `getApplications`; bổ sung test `scoring_source`-only giữ `embeddingState: "UNKNOWN"` | `frontend/src/services/api/apiApplicationService.js`, `frontend/src/tests/matching-provenance.test.js` |
| **P7-07** — Shared matching result UI | `MatchingResultPanel.jsx` (polling, abort, retry, provenance) | Thêm tóm tắt breakdown nghiệp vụ (`rule_score`, `semantic_score`, `candidate_experience_years`, `shortlist_threshold`...), hiển thị `FAILED` theo `result.message` khi chưa hết attempts, thêm `text-wrap text-break` cho mọi badge provenance, và giữ hiển thị `provenance?.scoringLabel` khi payload chỉ có `scoring_source` (`hybrid_v1`) | `frontend/src/components/matching/MatchingResultPanel.jsx`, `frontend/src/tests/matching-result.test.jsx` |
| **P7-29** — Tích hợp Candidate & Recruiter | `CandidateDetailModal` đã gắn panel; `RankingView` giữ `rankingList` riêng | Gắn `MatchingResultPanel` vào `ApiApplications.jsx` (`ApplicationDetail` của Candidate); đồng bộ `EmployerPortal.jsx` làm mới `candidates` & `RankingView` (`refreshTrigger`) từ API khi matching hoàn tất; hỗ trợ `AbortController` trong `RankingView`; gia cố `run_matching_live_suite.ps1` bao toàn bộ Pha 1 + Pha 2 trong `try/finally`, dừng `backend-matching-failure` trước khi khôi phục `backend`/`frontend` từ `compose.yaml`, kiểm tra exit code & readiness sau khôi phục, ghi `runner-status.json`; bổ sung `test_live_suite_runner.ps1` (4 ca harness) | `frontend/src/components/candidate/ApiApplications.jsx`, `frontend/src/pages/employer/EmployerPortal.jsx`, `frontend/src/pages/employer/views/RankingView.jsx`, `frontend/src/tests/candidate-api-flow.test.jsx`, `frontend/src/tests/ranking.test.jsx`, `scripts/contract-tests/run_matching_live_suite.ps1`, `scripts/contract-tests/test_live_suite_runner.ps1` |

## 2. Kết quả kiểm thử

- `cd frontend && npm run lint`: **PASS** (`0` errors, `85` warnings, exit code `0`)
- `cd frontend && npm test`: **PASS** (`34` files, `268` tests passed, exit code `0`)
- `cd frontend && npm run build`: **PASS** (`495` modules, built in `1.31s`, exit code `0`)
- `.\scripts\contract-tests\test_live_suite_runner.ps1`: **PASS (Orchestration verification only)** (`5/5` harness cases `H1`..`H5` + UTF-8 no-BOM & Python/Node JSON parse, exit code `0`)
- `cd backend && ./mvnw.cmd test "-Dtest=MatchScoreContractTest"` + `python scripts/contract-tests/test_matching_contract.py --java-artifacts`: **PASS** (`2` Java tests, `TC-C01`..`TC-C04`, exit code `0` trên `2079c25`; backend không đổi sau đó)
- **Live HTTP (`TC-L01`..`TC-L11`) trên `0d1325d`:** **PASS (11/11, exit code `0`)** trên project `matchajob-p7-test` (`.env.p7-test.local`, cổng `15174`/`18083`/`18084` do `15173`/`18081` đang được `matchajob-p602-test` sử dụng). `runner-status.json` (đã ghi chuẩn UTF-8 không BOM) xác nhận `mainError: null`, `cleanupErrors: []`, `restored: true`; `backend-matching-failure-1` đã dừng (`Exited 143`); `backend-1` & `frontend-1` healthy với `MATCHAJOB_CV_PROCESSING_ENABLED=true`.
- **Browser E2E (`http://localhost:15174`, `VITE_DATA_SOURCE=api`):** **PASS cho luồng chính (exit code `0`)** — đã chạy lại trên frontend sau khi sửa review: Candidate (`ApiApplications`: `80/100` DOCX -> chuyển đơn `62/100`), Recruiter (`RankingView`: `#1 80%` DOCX trước `#2 51%` PDF + `CandidateDetailModal` với `redundantRefetchesOnModalOpen: 0`), viewport `390`/`768`/`1366` `overflow: false`, `0` console/page errors. Các ca phụ chưa chạy trên Browser (`PENDING`/`FAILED`/`Retry` UI, `401`/`403` UI, `scoring_source`-only trên live worker) ghi nhận `NOT_RUN` ở tầng Browser E2E và đã được phủ bằng Component/Live HTTP. Xem chi tiết & trace `Worker -> DB -> API -> UI` tại `docs/qa/p7-viet-khang-matching-fe/self-test.md`.
- **CI GitHub Actions (PR #65):** Đã xanh `4/4` (`ai-worker`, `backend`, `compose-config`, `frontend`) trên `9f6eceb`; các commit sửa review mới nhất tiếp tục chạy CI trên PR #65 (Ready for Review, chờ duyệt từ `Thongphan76`, `Pkhang16`, `DavidHHH2404`, `Zelrious`, `ja-gnahk`).
- **Policy chờ xác nhận (Khải Vạn):** Candidate có được xem `Ngưỡng shortlist`, `Ngưỡng review` và raw JSON `breakdown` trên `ApiApplications` hay không (**Chờ xác nhận**, chưa tự thay đổi nghiệp vụ).
