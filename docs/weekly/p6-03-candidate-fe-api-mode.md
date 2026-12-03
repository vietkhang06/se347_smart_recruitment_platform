# P6-03 — Candidate FE API Mode (Update 7)

**Owner:** Nguyễn Thông (PNT)
**Branch:** `feature/update_7_pnt-candidate-fe-api-mode`
**Base commit:** `d90edf5`
**Ngày kiểm thử:** 03/12/2026

## 1. Môi trường kiểm thử

- Docker Compose: frontend, backend, database, ai-worker đều healthy.
- Smoke test: `PASS smoke demo`.
- Frontend: `http://localhost:5173`.
- Backend API: `http://localhost:8081/api`.
- Dữ liệu kiểm thử được tạo và lưu qua Backend/PostgreSQL.
- Không sử dụng chế độ MOCK cho luồng kiểm thử thực tế.

## 2. Kết quả nghiệm thu Candidate

| ID | Hạng mục | Kết quả |
|---|---|---|
| C01 | Đăng ký, đăng nhập Candidate qua API | PASS |
| C02 | Danh sách việc làm từ Backend | PASS |
| C03 | Lọc từ khóa `frontend`, xóa bộ lọc | PASS |
| C04 | Xem chi tiết React Frontend Developer | PASS |
| C05 | Tải CV PDF và chọn CV mặc định | PASS |
| C06 | Gửi đơn ứng tuyển thành công | PASS |
| C07 | Xem đơn vừa nộp và trạng thái | PASS |
| C08 | Reload F5, đơn vẫn xuất hiện | PASS |
| C09 | Xem chi tiết, thư giới thiệu và lịch sử | PASS |
| C10 | Responsive lịch sử và modal tại 390x844 | PASS qua ảnh trực quan |

Luồng E2E đã thực hiện:
Đăng nhập -> tìm việc -> xem chi tiết -> tải CV -> chọn CV ->
ứng tuyển -> xem lịch sử -> F5 -> mở chi tiết và timeline.

## 3. Thay đổi Frontend

- `frontend/src/components/candidate/ApiApplications.jsx`:
  dịch lý do lịch sử `Application submitted` thành
  `Đã gửi hồ sơ ứng tuyển` khi hiển thị.
- `frontend/src/tests/candidate-api-flow.test.jsx`:
  bổ sung regression test xác nhận bản dịch và không còn dòng tiếng Anh.

Không thay đổi hợp đồng API hoặc dữ liệu lịch sử trong Backend.

## 4. Kết quả kiểm thử tự động

- Lint: 0 errors, 84 warnings, exit code 0.
- Vitest: 32/32 files, 219/219 tests PASS (exit code 0).
- Production build: PASS, 494 modules transformed.
- Git diff --check: PASS.
- Chạy Vitest tuần tự với `--maxWorkers=1 --no-file-parallelism`
  để tránh lỗi cấp phát bộ nhớ trên máy kiểm thử.

## 5. Vấn đề và giới hạn còn lại

### Tên doanh nghiệp trên trang việc làm

Danh sách/chi tiết tin tuyển dụng hiển thị
`Chưa cung cấp tên doanh nghiệp`, trong khi lịch sử đơn
hiển thị `MatchaJob Demo Corp`.

Nguyên nhân xác định từ source:
`JobSummaryResponse` và `JobDetailResponse` của Backend
chưa cung cấp trường `companyName`, nhưng Frontend
`jobService.mapApiJob()` đang đọc trường này.

Cần phối hợp owner Backend Job để bổ sung tên doanh nghiệp
đúng theo dữ liệu, sau đó kiểm thử lại.
Không gán cứng tên công ty trong Frontend.

### Kiểm thử chưa xác nhận trực tiếp

- Đã đo HTTP status và thời gian phản hồi của 4 API thật; xem docs/weekly/p6-03-api-http-evidence.md. Chưa đo riêng tất cả request trong luồng E2E.
- Đã bổ sung 6 regression test cho empty state, mất mạng, thử lại, 403, 409 và lỗi chi tiết. Chưa kiểm thử trực tiếp toàn bộ tình huống lỗi trên trình duyệt.
- Responsive đã kiểm tra trang lịch sử/modal tại 390x844;
  chưa kiểm tra tất cả trang Candidate ở mọi kích thước.
- Ảnh desktop/mobile đã được chụp trong quá trình kiểm thử,
  nhưng chưa bổ sung thành file evidence trong repository.
- Chưa có video quay toàn bộ luồng.

### Bằng chứng bổ sung ngày 03/12/2026

- Test mới: `frontend/src/tests/candidate-api-error-states.test.jsx`.
- Toàn bộ frontend test chạy thành công với 1 worker.
- Lint: 0 lỗi, 84 cảnh báo.
- Production build: PASS.

Kết quả HTTP API thật:

| API | Status | Thời gian |
|---|---:|---:|
| Job search | 200 | 122.9 ms |
| Categories | 200 | 26.3 ms |
| Job detail | 200 | 39 ms |
| Applications không có token | 401 | 202.3 ms |

Chi tiết tại `docs/weekly/p6-03-api-http-evidence.md`.
## 6. Kết luận

Luồng Candidate chính qua Backend API thật hoạt động thành công,
bao gồm nộp hồ sơ và giữ dữ liệu sau reload.

Thay đổi Frontend trong Update 7 có regression test và
toàn bộ test/build đều đạt.

Các giới hạn ở mục 5 cần được theo dõi trước khi xác nhận
nghiệm thu hoàn chỉnh toàn bộ task.