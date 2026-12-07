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
| **P7-07** — Shared matching result UI | `MatchingResultPanel.jsx` (polling, abort, retry, provenance) | Thêm tóm tắt breakdown nghiệp vụ (`rule_score`, `semantic_score`, `candidate_experience_years`, `shortlist_threshold`...), hiển thị `FAILED` theo `result.message` khi chưa hết attempts, thêm `text-wrap text-break` cho mọi badge provenance | `frontend/src/components/matching/MatchingResultPanel.jsx`, `frontend/src/tests/matching-result.test.jsx` |
| **P7-29** — Tích hợp Candidate & Recruiter | `CandidateDetailModal` đã gắn panel; `RankingView` giữ `rankingList` riêng | Gắn `MatchingResultPanel` vào `ApiApplications.jsx` (`ApplicationDetail` của Candidate); đồng bộ `EmployerPortal.jsx` làm mới `candidates` & `RankingView` (`refreshTrigger`) từ API khi matching hoàn tất; hỗ trợ `AbortController` trong `RankingView`; gia cố `run_matching_live_suite.ps1` (`-ProjectName`, `-EnvFile`, readiness check, `try/finally`, khôi phục `compose.yaml` bật lại CV scheduler) | `frontend/src/components/candidate/ApiApplications.jsx`, `frontend/src/pages/employer/EmployerPortal.jsx`, `frontend/src/pages/employer/views/RankingView.jsx`, `frontend/src/tests/candidate-api-flow.test.jsx`, `frontend/src/tests/ranking.test.jsx`, `scripts/contract-tests/run_matching_live_suite.ps1` |

## 2. Kết quả kiểm thử tự động (trên commit `2079c25`)

- `cd frontend && npm run lint`: **PASS** (`0` errors, `84` warnings baseline sẵn có — `0` warning mới từ patch P7, exit code `0`)
- `cd frontend && npm test`: **PASS** (`33` files, `262` tests passed, exit code `0`)
- `cd frontend && npm run build`: **PASS** (`495` modules, built in `1.98s`, exit code `0`)
- `cd backend && ./mvnw.cmd test "-Dtest=MatchScoreContractTest"` + `python scripts/contract-tests/test_matching_contract.py --java-artifacts`: **PASS** (`TC-C01`..`TC-C04`, exit code `0`)
- **Live HTTP & Browser E2E trên nhánh `feat/p7-viet-khang-matching-fe`:** **NOT_RUN / BLOCKED** do `com.docker.service` ở trạng thái `Stopped` và `npipe:////./pipe/dockerDesktopLinuxEngine` chưa sẵn sàng (cần thao tác GUI bật Docker Desktop trên Windows). Xem chi tiết tại `docs/qa/p7-viet-khang-matching-fe/self-test.md`.
