# Bàn giao API Saved Jobs cho Candidate FE Retest (P8-19)

- **Ngày cập nhật:** `2026-12-20`
- **Controller:** `backend/src/main/java/com/matchajob/savedjob/controller/SavedJobController.java`
- **Service:** `backend/src/main/java/com/matchajob/savedjob/service/SavedJobService.java`
- **Base URL (local):** `http://localhost:8080/api/v1/saved-jobs`
- **Xác thực:** Bắt buộc gửi header `Authorization: Bearer <accessToken>` (role `CANDIDATE`).

---

## 1. Tóm tắt các lỗi 500 đã được khắc phục

1. **Ghép SQL thiếu khoảng trắng** trong các truy vấn lọc tin hiển thị (`SavedJobService`) đã được sửa bằng `.formatted(VISIBLE_JOB_CONDITION)`.
2. **Lỗi kiểu thời gian với PostgreSQL JDBC `42.7.4`** trong `saveJob`: trước đó truyền trực tiếp `java.time.Instant` vào `JdbcClient` gây lỗi `500 Internal Server Error` (`Can't infer the SQL type to use for an instance of java.time.Instant`). Đã đổi sang `Timestamp.from(now)` và đọc lại bằng `query(Timestamp.class).single().toInstant()`.
3. **Chống lưu trùng & idempotent race-safe** trong `saveJob`: dùng `INSERT INTO saved_jobs (user_id, job_id, saved_at) VALUES (?, ?, ?) ON CONFLICT (user_id, job_id) DO NOTHING` rồi `SELECT saved_at`.
4. **Cập nhật `totalSaved` tức thời khi bỏ lưu** trong `removeSavedJob`: đổi từ `savedJobRepository.deleteByIdUserIdAndIdJobId(...)` (chưa flush trước khi đếm qua `JdbcClient` trong cùng transaction) sang `jdbcClient.sql("DELETE FROM saved_jobs WHERE user_id = ? AND job_id = ?")`.

---

## 2. Danh sách API Endpoints

| Method | Path | Mục đích | Query / Path params | Response (`200 OK`) |
| --- | --- | --- | --- | --- |
| `PUT` | `/{jobId}` | Lưu tin tuyển dụng (idempotent) | `jobId` (`UUID`) | `SavedJobStatusResponse` |
| `POST` | `/{jobId}` | Alias của `PUT /{jobId}` | `jobId` (`UUID`) | `SavedJobStatusResponse` |
| `DELETE` | `/{jobId}` | Bỏ lưu tin tuyển dụng (idempotent) | `jobId` (`UUID`) | `SavedJobStatusResponse` |
| `GET` | `/` | Danh sách tin đã lưu (phân trang) | `page` (mặc định `0`), `size` (mặc định `10`), `onlyOpen` (mặc định `false`), `keyword` (tùy chọn) | `PageResponse<SavedJobItemResponse>` |
| `GET` | `/count` | Đếm số tin đã lưu đang hiển thị | Không | `SavedJobCountResponse` |
| `GET` | `/ids` | Danh sách ID tin đã lưu | Không | `SavedJobIdsResponse` |

---

## 3. Cấu trúc Response & Mã lỗi

### `SavedJobStatusResponse` (`PUT` / `POST` / `DELETE /{jobId}`)

```json
{
  "jobId": "4856838c-dea0-4eda-bb4e-4479002b2a6a",
  "saved": true,
  "savedAt": "2026-12-20T06:28:31.301603Z",
  "totalSaved": 1
}
```

Khi gọi `DELETE /{jobId}`:

```json
{
  "jobId": "4856838c-dea0-4eda-bb4e-4479002b2a6a",
  "saved": false,
  "savedAt": null,
  "totalSaved": 0
}
```

### `SavedJobIdsResponse` (`GET /ids`)

Sắp xếp theo `saved_at DESC, job_id ASC`, tự động loại tin `draft`, `pending` và tin đã xóa mềm (`deleted_at IS NOT NULL`).

```json
{
  "jobIds": [
    "2c0fd96a-3633-421b-99ba-7e2b369ee463",
    "4856838c-dea0-4eda-bb4e-4479002b2a6a"
  ],
  "count": 2
}
```

### `SavedJobCountResponse` (`GET /count`)

```json
{
  "count": 2
}
```

### `SavedJobItemResponse` (phần tử trong `GET /`)

Các trường trả về:

- `jobId` (`UUID`)
- `companyId` (`UUID`)
- `companyName` (`String`)
- `categoryName` (`String`)
- `title` (`String`)
- `slug` (`String`)
- `level` (`String`)
- `workType` (`String`)
- `location` (`String`)
- `salaryMode` (`String`)
- `salaryMin` (`Long`)
- `salaryMax` (`Long`)
- `salaryCurrency` (`String`)
- `status` (`String`)
- `deadline` (`LocalDate`, `YYYY-MM-DD`)
- `postedAt` (`Instant`, ISO-8601 UTC)
- `savedAt` (`Instant`, ISO-8601 UTC)
- `acceptingApplications` (`boolean`, tính theo ngày hiện tại múi giờ `Asia/Ho_Chi_Minh`)

### Xử lý lỗi (`ProblemDetail`)

- **`404 Not Found`:** Tin tuyển dụng không tồn tại, đang ở trạng thái `draft`/`pending`, hoặc đã xóa mềm (`JobNotFoundException`).
- **`400 Bad Request`:** Cố lưu tin không ở trạng thái `active`, ví dụ `closed` hoặc `paused` (`IllegalStateException`).
- **`401 Unauthorized`:** Thiếu hoặc sai Bearer JWT.

---

## 4. Checklist bàn giao cho Candidate FE retest

- [ ] Gọi `GET /api/v1/saved-jobs/ids` và `GET /api/v1/saved-jobs/count` sau khi đăng nhập — trả `200 OK`, không còn lỗi `500`.
- [ ] Nhấn lưu tim (`PUT` hoặc `POST /{jobId}`): icon chuyển sang đã lưu, `totalSaved` tăng đúng `+1`, bấm lặp lại vẫn trả `200` và không nhân đôi bản ghi.
- [ ] Nhấn bỏ lưu tim (`DELETE /{jobId}`): icon chuyển về chưa lưu, `totalSaved` giảm ngay `-1` trong response (không cần gọi lại `/count` mới đúng).
- [ ] Reload (F5) trang danh sách việc làm và trang Saved Jobs: trạng thái tim, số đếm và thứ tự (`saved_at DESC`) giữ nguyên.
- [ ] Chuyển đổi giữa **2 tài khoản Candidate khác nhau**: danh sách `/ids`, `/count` và trang `GET /` tách biệt hoàn toàn giữa hai tài khoản.
- [ ] Thử filter `onlyOpen=true` và `keyword=...` trên `GET /api/v1/saved-jobs`.
- [ ] Kiểm tra hiển thị khi lưu tin đã đóng/tạm dừng (`400`) hoặc tin bị xóa/ẩn (`404`).

---

## 5. Kết quả kiểm thử Backend đã verify trên PostgreSQL 16 thật

- **Môi trường:** `matchajob-p8-test-db` (`pgvector/pgvector:pg16`, `localhost:5433/matchajob_test`, Flyway V1–V15, `JAVA_TOOL_OPTIONS="-Duser.timezone=Asia/Ho_Chi_Minh"`).
- `SavedJobServiceTest`: **6/6 PASS** (unit test).
- `SavedJobPostgresIT`: **3/3 PASS** (`getIdsCountAndList_visibilityOrderingAndFilters`, `saveRemoveDuplicateAndConcurrency`, `accountIsolation`).
- Lệnh chạy lại:

```powershell
$env:JAVA_TOOL_OPTIONS = "-Duser.timezone=Asia/Ho_Chi_Minh"
.\mvnw.cmd -B -ntp test "-Dtest=SavedJobServiceTest" failsafe:integration-test failsafe:verify "-Dit.test=SavedJobPostgresIT"
```

---

## 6. Ghi chú chạy backend local (nếu FE tự bật backend)

- Đảm bảo Docker Desktop đang chạy và PostgreSQL lắng nghe ở cổng `5433`.
- Đặt biến môi trường múi giờ trước khi chạy trên Windows để tránh PostgreSQL 16 từ chối `Asia/Saigon`:
  ```powershell
  $env:JAVA_TOOL_OPTIONS = "-Duser.timezone=Asia/Ho_Chi_Minh"
  ```
