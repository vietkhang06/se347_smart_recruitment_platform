# SE347 — Phase 6 (`P6-04`) — Báo Cáo Nghiệm Thu Recruiter FE & Quy Chuẩn Xử Lý Quyền FE (`401`/`403`)

- **Owner:** Bảo Khanh (`Zelrious`)
- **Mã task:** `P6-04 — Recruiter FE và xử lý quyền FE` (Phase 6: `28/11/2026 – 02/12/2026`)
- **Nhánh làm việc:** `feat/p6-04-recruiter-fe-auth-policy` (tách từ `origin/main` commit `3acf529`)
- **Tài liệu quy chuẩn đã chốt:** [`docs/FE_AUTH_401_403_POLICY.md`](../FE_AUTH_401_403_POLICY.md)

---

## 1. Môi trường kiểm thử thực tế (Full-stack Docker Compose — API Mode)

| Thành phần | Trạng thái | Chi tiết |
|---|---|---|
| `database` (`pgvector/pgvector:pg16`) | **HEALTHY** | Flyway `V1`–`V8` trên volume sạch (`scripts/reset-db-dev.ps1 -Environment demo -Force`) |
| `ai-worker` (FastAPI `AI_PROVIDER=deterministic`) | **HEALTHY** | Hybrid rule + semantic pgvector (`v1.0-hybrid-60-40`) |
| `backend` (Spring Boot 3.3.4 / Java 21) | **HEALTHY** | `http://localhost:8081/api` |
| `frontend` (React 19 + Vite, `VITE_DATA_SOURCE=api`) | **HEALTHY** | `http://localhost:5173` |
| Thời gian khởi động 4 service (`docker compose up -d --wait`) | **25.27s** | `scripts/smoke-demo.ps1`: **PASS 10/10** (`PASS smoke demo`) |

### Tài khoản & dữ liệu tạo thật qua API để kiểm thử
- **Employer A (Chủ công ty `MatchaTech Vietnam JSC`):** `recruiter.a@matchajob.vn` / `Password123!` (`companyId`: `0237102e-7f9c-4b83-89d7-73e317e737da`)
- **Employer B (Chủ công ty `Partner Studio B` — test ownership chéo `403`):** `recruiter.b@matchajob.vn` / `Password123!`
- **Candidate AI (`Lê Hoàng Nam` — upload CV DOCX thật, ứng tuyển & chấm điểm AI `80/100`):** `candidate.ai@matchajob.vn` / `Password123!` (`applicationId`: `ae534223-81ee-4791-97f7-3414ab4d2c59`, `cvVersionId`: `5e284486-6a21-42c1-905d-08de2bb094be`)
- **Candidate A & B:** `candidate.a@matchajob.vn`, `candidate.b@matchajob.vn` / `Password123!`

---

## 2. Tóm tắt các hạng mục đã hoàn thiện & lỗi P0/P1 đã khắc phục

1. **Chốt và triển khai Quy chuẩn chung FE xử lý Token / Role / `401` / `403`** (`docs/FE_AUTH_401_403_POLICY.md`, `authPolicy.js`, `httpClient.js`, `AuthContext.jsx`, `RequireRole.jsx`, `Header.jsx`, `LoginPage.jsx`):
   - `401` (token hết hạn/sai/tài khoản bị khóa giữa phiên): xóa phiên 1 lần (chống spam toast khi nhiều API trả `401` song song), điều hướng về `/login?role=...` kèm banner cảnh báo `[data-testid="session-expired-notice"]` và quay lại `state.from` an toàn khi đăng nhập đúng role.
   - `403` (sai role ở route hoặc sai ownership ở API): **giữ nguyên phiên**, không logout, hiển thị thông báo quyền rõ ràng; sửa bug `Header.jsx` không còn lộ menu Employer/Admin khi Candidate mở `/employer` hoặc `/admin`.
   - Lỗi mạng (`status = 0`) khi `restore()`: không xóa token, hiện nút **Thử lại**.
2. **Bỏ toàn bộ silent fallback sang mock ở API mode** (`apiCompanyService.js`, `apiJobService.js`, `apiInterviewService.js`, `apiStatisticsService.js`): lưu thất bại / mất mạng / `403` đều ném lỗi thật lên UI, không báo thành công giả.
3. **Sửa lệch contract `snake_case` của Company** (`companyMapper.js`, `CompanyView.jsx`): gửi đúng `short_name`, `tax_code`, `logo_url`, `cover_image_url` khớp `UpdateCompanyRequest.java`, loại bỏ dữ liệu giả FPT.
4. **Nối `cvVersionId` xem/tải CV thật cho Nhà tuyển dụng** (`applicationMapper.js`, `MatchingResultPanel.jsx`, `CandidateDetailModal.jsx`): nhận `cvVersionId` từ `GET /v1/applications/{id}/match`, kích hoạt nút **Xem tệp CV** gọi `GET /v1/candidates/{cid}/cv/{vid}/download?disposition=inline` kèm JWT.
5. **Tải đủ `JobDetailResponse` khi Sửa / Xem chi tiết tin** (`EmployerPortal.jsx`, `JobsView.jsx`, `JobComposerModal.jsx`): gọi `jobService.getJobById(job.id)` trước khi mở modal và bỏ ràng buộc `reqTags` không tồn tại trên BE khi `mode === "edit"`.
6. **Đồng bộ `ProfileView` HR với `GET/PATCH /v1/users/me`** và dọn fallback trong `RankingView.jsx`.

---

## 3. Quality Gates Tự Động (Frontend)

| Quality Gate | Lệnh chạy | Kết quả |
|---|---|---|
| Unit & Component Tests | `cd Frontend && npm test -- --run` | **PASS — 24/24 files, 164/164 tests** (gồm 7 test mới `auth-policy-401-403.test.jsx` + 9 test mới `recruiter-p6-04-api-mode.test.jsx`) |
| Linter | `cd Frontend && npm run lint` (`oxlint`) | **PASS — 0 errors** |
| Production Build | `cd Frontend && npm run build` | **PASS** (`built in 588ms`) |

---

## 4. Kết quả Kiểm thử API Thực Tế & Đo Thời Gian Phản Hồi

### 4.1. Bảng ca kiểm thử API (Backend + PostgreSQL + AI Worker thật)

| Ca | Nội dung | Endpoint | HTTP kỳ vọng / thực tế | Thời gian | Kết quả |
|---|---|---|---|---|---|
| `API-01` | Employer đăng nhập & `/users/me` | `POST /v1/auth/login` | `200` / `200` | `168.0 ms` | **PASS** |
| `API-02` | Employer A tạo công ty thật | `POST /v1/companies` | `201` / `201` | `88.3 ms` | **PASS** |
| `API-03` | Sửa công ty (`snake_case`: `short_name`, `tax_code`, `logo_url`, `cover_image_url`, 3 `perks`) & đối chiếu sau reload | `PUT /v1/companies/{id}` + `GET` | `200` / `200` | `41.0 ms` (GET `13.9 ms`) | **PASS** |
| `API-04` | Tạo tin tuyển dụng (`active`) | `POST /v1/employer/jobs` | `201` / `201` | `117.8 ms` | **PASS** |
| `API-05` | Tải danh sách tin của công ty | `GET /v1/employer/jobs` | `200` / `200` | `96.4 ms` (warm p50 `25.5 ms`) | **PASS** |
| `API-06` | Tải chi tiết JD đầy đủ trước khi sửa | `GET /v1/jobs/{id}` | `200` / `200` | `21.6 ms` | **PASS** |
| `API-07` | Cập nhật tin tuyển dụng | `PUT /v1/employer/jobs/{id}` | `200` / `200` | `61.5 ms` | **PASS** |
| `API-08` | Đóng tin & xác nhận `status=closed` sau reload | `PATCH /v1/employer/jobs/{id}/status` | `200` / `200` | `27.3 ms` | **PASS** |
| `API-09` | Candidate upload CV DOCX thật (`sync=true`) → `extracted` | `POST /v1/candidates/{cid}/cv?sync=true` | `202` / `202` | `164.5 ms` | **PASS** |
| `API-10` | Candidate ứng tuyển tin của Employer A | `POST /v1/applications` | `201` / `201` | `32.1 ms` | **PASS** |
| `API-11` | AI Worker chấm điểm thật (`status=COMPLETED`, `overallScore=80`, `skillsScore=100`, 6 kỹ năng khớp, có `cvVersionId`) | `GET /v1/applications/{id}/match` | `200` / `200` | `23.9 ms` (worker < 2s) | **PASS** |
| `API-12` | Tải danh sách ứng viên của công ty | `GET /v1/employer/applications` | `200` / `200` | `33.7 ms` | **PASS** |
| `API-13` | Tải bảng xếp hạng AI (`totalCandidates=3`) | `GET /v1/jobs/{id}/applications/ranking` | `200` / `200` | `27.1 ms` | **PASS** |
| `API-14` | Employer A tải/xem tệp CV ứng viên đã nộp | `GET /v1/candidates/{cid}/cv/{vid}/download` | `200` / `200` | `32.1 ms` | **PASS** |
| `API-15` | Chuyển giai đoạn ứng viên (`new -> screening`) & kiểm tra reload + history | `PATCH /v1/applications/{id}/stage` | `200` / `200` | `18.6 ms` | **PASS** |
| `SEC-01` | Đăng nhập sai mật khẩu | `POST /v1/auth/login` | `401` / `401` (`INVALID_CREDENTIALS`) | `85.5 ms` | **PASS** |
| `SEC-02` | Token sai/hết hạn gọi API Employer | `GET /v1/employer/jobs` | `401` / `401` | `21.4 ms` | **PASS** |
| `SEC-03` | Candidate gọi API Employer (sai vai trò) | `GET /v1/employer/jobs` | `403` / `403` | `25.7 ms` | **PASS** |
| `SEC-04` | Employer B sửa công ty của Employer A | `PUT /v1/companies/{compA}` | `403` / `403` | `35.2 ms` | **PASS** |
| `SEC-05` | Employer B đóng tin của Employer A | `PATCH /v1/employer/jobs/{jobA}/status` | `403` / `403` | `13.5 ms` | **PASS** |
| `SEC-06` | Employer B đổi stage đơn của Employer A | `PATCH /v1/applications/{appA}/stage` | `403` / `403` | `15.9 ms` | **PASS** |
| `SEC-07` | Employer B tải CV ứng viên không nộp công ty mình | `GET /v1/candidates/{cid}/cv/{vid}/download` | `403` / `403` | `14.3 ms` | **PASS** |
| `VAL-01` | Tạo tin với tiêu đề rỗng | `POST /v1/employer/jobs` | `400` / `400` | `36.9 ms` | **PASS** |
| `VAL-02` | Sửa công ty với email sai định dạng | `PUT /v1/companies/{id}` | `400` / `400` | `15.3 ms` | **PASS** |

- **Tổng hợp API:** **24/24 PASS (0 FAIL)**.

### 4.2. Số liệu thời gian tải danh sách & lưu trạng thái (Warm benchmark)

| Thao tác | Số lượt đo | Các lần đo (ms) | p50 | Trung bình |
|---|---:|---|---:|---:|
| Tải danh sách tin (`GET /v1/employer/jobs`) | 5 | `27.8, 30.4, 10.1, 10.6, 25.5` | **25.5 ms** | **20.9 ms** |
| Tải danh sách ứng viên (`GET /v1/employer/applications`) | 5 | `33.9, 26.5, 32.2, 29.8, 31.4` | **31.4 ms** | **30.8 ms** |
| Tải bảng xếp hạng AI (`GET /v1/jobs/{id}/applications/ranking`) | 5 | `8.9, 24.7, 31.1, 28.5, 8.1` | **24.7 ms** | **20.3 ms** |
| Tải chi tiết điểm matching (`GET /v1/applications/{id}/match`) | 5 | `11.4, 29.5, 34.1, 29.4, 31.6` | **29.5 ms** | **27.2 ms** |
| Lưu chuyển giai đoạn (`PATCH /v1/applications/{id}/stage`) | 4 | `35.6, 27.3, 31.4, 11.4` | **29.35 ms** | **26.4 ms** |

---

## 5. Kết quả Kiểm thử Giao Diện Trực Tiếp theo Kịch Bản 7 Phần (Desktop `1366x768` & Mobile `390x844`)

- **Console Errors:** **`0`** trên toàn bộ 7 kịch bản (Desktop + Mobile + Offline + `401`/`403`).

| Kịch bản | Viewport | Thao tác thực tế tại `http://localhost:5173` & HTTP thực tế | Kết quả |
|---|---|---|---|
| **KB-1: Hồ sơ Doanh nghiệp** (`/employer#company`) | Desktop `1366x768` | Nạp đúng `MatchaTech Vietnam JSC`, MST `0318880001`, 3 perks thật; nhập email sai `email-sai` → chặn validation (`0` request); đổi ảnh bìa preset #2 + thêm phúc lợi `Khám sức khỏe định kỳ hàng năm` + đổi thành phố `TP. Hồ Chí Minh (Thủ Đức)` → `PUT 200`, reload `F5` vẫn còn nguyên | **PASS** |
| **KB-2: Quản lý Tin tuyển dụng** (`/employer#jobs`) | Desktop `1366x768` | Lọc `KHONG_TON_TAI_999` → trạng thái rỗng rõ ràng; mở **Xem chi tiết JD** (`GET /v1/jobs/{id}` `200`); mở **Chỉnh sửa tin** nạp đủ Địa chỉ & Mô tả, đổi tiêu đề `[Test UI]` → `PUT 200` (không bị chặn `reqTags`); bấm **Tạm dừng nhận đơn** → `PATCH 200`, reload `F5` giữ nguyên tiêu đề & `Tạm dừng`; mở lại `Tiếp tục tuyển dụng` → `PATCH 200` | **PASS** |
| **KB-3: Ranking AI, Xem CV & Đổi giai đoạn** (`/employer#ranking`, `#candidates`) | Desktop `1366x768` | `Lê Hoàng Nam` #1 (`80%`); mở modal **Hồ sơ** thấy `80/100`, Kỹ năng `100/100`, 6 kỹ năng khớp, giải thích AI; nút **Xem tệp CV** được bật và gọi `GET .../download?disposition=inline` trả `200`; đổi stage `Sàng lọc -> Bài kiểm tra` (`PATCH 200`); reload `/employer#candidates` giữ nguyên `Bài kiểm tra` | **PASS** |
| **KB-4: Hồ sơ cá nhân HR** (`/employer#profile`) | Desktop `1366x768` | Hiển thị tên thật `Bảo Khanh HR` (không còn `Nguyễn Lan Anh`), công ty `MatchaTech Vietnam JSC`, email khóa `readOnly`, không có nút đổi mật khẩu giả; sửa thành `Bảo Khanh Talent Lead` + `+84909111222` → `PATCH /v1/users/me` `200`, reload `F5` giữ nguyên | **PASS** |
| **KB-5: Mất mạng / Server down (Strict API mode)** | Desktop `1366x768` | Dừng container `backend` (`ERR_CONNECTION_REFUSED`): bấm Lưu công ty → Alert đỏ + Toast đỏ (`0` toast xanh); bấm Tạm dừng tin → Toast đỏ, badge giữ `Đang tuyển`; bấm chuyển stage Kanban → Toast đỏ, thẻ giữ nguyên cột `Bài kiểm tra`; bấm `F5` reload khi Offline → **không đá về `/login`**, giữ token, hiện Alert + nút **Thử lại**; bật lại `backend` → bấm **Thử lại** → `GET /v1/users/me 200`, vào lại `/employer#pipeline` ngay không cần đăng nhập lại | **PASS** |
| **KB-6A: `401` Sai mật khẩu lúc đăng nhập** | Desktop `1366x768` | Đăng nhập `recruiter.a@matchajob.vn` / `WrongPass123!` → `POST /v1/auth/login` `401`; hiện `.alert-danger` `"Email hoặc mật khẩu không đúng."`, **`0`** banner vàng hết phiên | **PASS** |
| **KB-6B: `401` Thu hồi token giữa phiên + `403 ACCOUNT_SUSPENDED` + Recovery** | Desktop `1366x768` | Đang đăng nhập Employer B trên `/employer#jobs`, khóa tài khoản trong DB → reload gọi `GET /v1/users/me` `401` → tự động chuyển `/login?role=employer` kèm banner vàng `[data-testid="session-expired-notice"]`; thử đăng nhập lại khi đang khóa → `POST /v1/auth/login` `403` hiện `"Tài khoản của bạn đã bị khóa bởi quản trị viên..."`; mở khóa tài khoản và đăng nhập lại (`200`) → tắt banner và tự quay lại đúng `/employer#jobs` | **PASS** |
| **KB-6C: `403` Sai vai trò ở Route & Cô lập Header** | Desktop `1366x768` | Đăng nhập Candidate (`candidate.ai@matchajob.vn`), truy cập thẳng `/employer#jobs` → hiện `[data-testid="forbidden-page"]` rõ vai trò + nút **Về hồ sơ Ứng viên**; Header giữ menu Ứng viên (`Việc làm`, không có `Tuyển dụng`); bấm **Về hồ sơ Ứng viên** vào `/candidate/profile` bình thường (phiên giữ nguyên) | **PASS** |
| **KB-6D: `403` Cô lập công ty (Cross-company)** | Desktop `1366x768` | Đăng nhập Employer B (`recruiter.b@matchajob.vn`) → chỉ hiển thị `Partner Studio B` với `0` tin (không lẫn dữ liệu `MatchaTech Vietnam JSC`); kèm test API `SEC-04..07` trả `403` cho cả Company/Job/Application/CV của Employer A | **PASS** |
| **KB-7: Responsive Mobile** (`390x844`) | Mobile `390x844` | Kiểm tra đủ 4 tab `#overview`, `#jobs`, `#pipeline` (có gợi ý vuốt ngang + mở modal **Hồ sơ** của `Lê Hoàng Nam` thấy `80/100` & nút **Xem tệp CV** enabled), `#company` → **`0` tràn ngang toàn trang** (`body/main/footer = 375.2px <= 390px`), **`0` console error** | **PASS** |

- **Tổng hợp UI thực tế theo kịch bản:** **10/10 hạng mục (7/7 kịch bản) PASS — 0 FAIL — 0 Console Errors**.

---

## 6. Ghi chú phối hợp nhóm phát hiện trong quá trình chạy thật

1. **Migration `V8__seed_demo_data.sql` vs DB volume cũ & `scripts/seed-data.ps1`:**
   - Trên DB volume cũ đã seed trước `V8`, `V8__seed_demo_data.sql` gặp lỗi FK ở `job_skills` do trùng tên skill (`Java`) với UUID khác; chạy trên DB sạch (`reset-db-dev.ps1`) thì `V1`–`V8` lên thành công hoàn toàn.
   - Sau khi `V8` đã tạo sẵn 1 user (`employer-seed@matchajob.vn`), `scripts/seed-data.ps1` tự động `SKIP` vì phát hiện `users > 0` (để bảo vệ dữ liệu). Cần lưu ý với Phạm Ngọc Gia Khang (`P6-01`) & Huỳnh Gia Khang (`P6-06`) khi chốt bộ dữ liệu demo cuối tuần.
2. **Fixture `scripts/fixtures/demo-cv.pdf` (331 bytes):**
   - File PDF tối giản này có cảnh báo `COSParser: end of stream offset` khiến AI Worker trả `400` khi trích xuất text. Khi dùng file `.docx` hợp lệ, toàn bộ luồng upload → trích xuất → ứng tuyển → AI Matching Hybrid (`80/100`) hoạt động mượt mà trong < 2 giây.
3. **Điểm polish nhỏ còn lại (không chặn nghiệm thu):**
   - Thẻ liên hệ HR ở cuối modal `JobComposerModal` vẫn đọc fallback từ `mockStore.getEmployerProfile()`; có thể đồng bộ với `/v1/users/me` ở lượt polish tiếp theo nếu cần.

---

## 7. Checklist quay video minh chứng cá nhân (nộp Sheet Phase 6)

1. Mở `http://localhost:5173/login?role=employer` → đăng nhập `recruiter.a@matchajob.vn` / `Password123!`.
2. Vào **Hồ sơ doanh nghiệp**: thử nhập email sai (hiện báo lỗi) → sửa hợp lệ → Lưu → `F5` reload đối chiếu.
3. Vào **Tin tuyển dụng**: tạo/sửa/đóng 1 tin → lọc từ khóa không tồn tại (trạng thái rỗng) → `F5` reload đối chiếu.
4. Vào **Xếp hạng AI / Quy trình**: mở hồ sơ `Lê Hoàng Nam` (điểm `80/100`, 6 kỹ năng khớp) → bấm **Xem tệp CV** → chuyển giai đoạn → `F5` reload đối chiếu.
5. Thử ca lỗi: bật DevTools Network **Offline** bấm lưu (hiện báo lỗi, không báo thành công); sửa `matchajob_access_token` thành chuỗi sai rồi reload (hiện banner `401` hết phiên trên `/login`); đăng nhập `candidate.ai@matchajob.vn` rồi vào `/employer` (hiện `403`, giữ phiên, Header giữ menu Ứng viên).
6. Chuyển DevTools sang chế độ Mobile (`390x844`) lướt qua Tổng quan / Tin tuyển dụng / Quy trình / Hồ sơ doanh nghiệp.
