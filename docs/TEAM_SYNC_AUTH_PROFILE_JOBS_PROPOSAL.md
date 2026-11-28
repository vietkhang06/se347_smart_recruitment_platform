# Đề Xuất Trao Đổi Nhóm — Hoàn Thiện Auth, Hồ Sơ Cá Nhân & Lưu Tin Yêu Thích

> **Người tổng hợp:** Bảo Khanh (`Zelrious`)
> **Đối tượng trao đổi:** Phúc Khang (`P6-05` Auth/User/Company BE), Huỳnh Gia Khang (`P6-06` Job BE), Nguyễn Thông (`P6-03` Candidate FE).
> **Bối cảnh:** Trong quá trình đối chiếu DB → BE → FE ở Phase 6, một số bảng/cột đã có sẵn trong PostgreSQL nhưng chưa có API hoặc chưa đồng bộ đầy đủ giữa BE và FE.

---

## 1. Những điểm đã xử lý ngay ở FE & BE nhỏ (để hệ thống nhất quán)
1. **Đăng nhập 1 form duy nhất:** Do `users.email` có `UNIQUE CONSTRAINT (uq_users_email)` và `POST /v1/auth/login` không dùng `role`, đã gộp `LoginPage` thành 1 form thống nhất + đồng bộ giao diện 4 trang Auth (`AuthLayout`, bỏ ảnh nền 800KB và bỏ AOS `zoom-in` gây giật).
2. **Thiết lập doanh nghiệp cho Employer mới:** Bổ sung form Onboarding gọi thẳng `POST /v1/companies` ngay trong `EmployerPortal` khi tài khoản Employer mới chưa có công ty.
3. **Avatar URL tài khoản:** Đã nối `avatar_url` từ `GET/PATCH /v1/users/me` vào `authService`, `Header` và `ProfileView` (HR).
4. **Giải quyết mâu thuẫn Xem chi tiết tin vs Lưu tin yêu thích (Phương án chuẩn sản phẩm):**
   - **BE (`SecurityConfig` + `JobController`):** Cho phép Public `GET /v1/jobs/{id}` đối với tin `status = 'active'` (giống tìm kiếm `GET /v1/jobs`); các tin không công khai (`draft`, `paused`, `closed`, `pending`) vẫn bắt buộc xác thực `401` và kiểm tra quyền sở hữu `403` (chỉ chủ tin hoặc Admin xem được).
   - **FE (`FavoritesContext`, `Header`, `JobCard`, `JobDetailPage`):** Bỏ lưu tin vào `matchajob-favorites:guest`; chỉ tài khoản `candidate` mới lưu được tin; khách bấm trái tim được hướng dẫn sang `/login`.

---

## 2. Các hạng mục đề xuất trao đổi nhóm (cần chốt DB / BE)

| # | Hạng mục | Hiện trạng DB | Cần bổ sung ở BE / FE | Owner đề xuất | Mức ưu tiên |
|---|---|---|---|---|---|
| **1** | **Mở rộng Form Đăng ký (`POST /v1/auth/register`)** | `users` đã có sẵn `full_name`, `phone` (không cần migration) | Mở rộng `RegisterRequest` nhận thêm `fullName` (bắt buộc) và `phone` (tùy chọn) thay vì tự cắt phần trước `@` của email làm tên. Sau khi BE mở rộng, FE (`RegisterPage`) mở lại ô Họ tên + SĐT ở API mode. | **Phúc Khang** (BE) + **Nguyễn Thông / Bảo Khanh** (FE) | **Cao** |
| **2** | **Đổi mật khẩu tài khoản đang đăng nhập** | `users.password_hash` đã có (không cần migration) | Thêm endpoint `POST /v1/users/me/password` (`{ currentPassword, newPassword }`): kiểm tra BCrypt mật khẩu cũ, validate độ dài `8..72` byte, lưu hash mới. FE nối vào `ProfileView` (HR) & `ApiProfileEditor` (Candidate). | **Phúc Khang** (BE) + **Bảo Khanh / Nguyễn Thông** (FE) | **Cao** |
| **3** | **Quên mật khẩu có xác thực OTP** | **Đã có sẵn bảng `password_reset_tokens`** (`user_id`, `token_hash`, `expires_at`, `used_at`) | Thêm 3 endpoint `/v1/auth/forgot-password`, `/v1/auth/verify-otp`, `/v1/auth/reset-password` dùng bảng `password_reset_tokens` (mã OTP 6 số hash, hạn 5–10 phút, đánh dấu `used_at`). Môi trường dev/demo gửi qua SMTP (Mailpit/Gmail) hoặc log mã dev. FE nối vào `ForgotPasswordPage` và thêm bước nhập mật khẩu mới. | **Phúc Khang** (BE) + **Nguyễn Thông / Bảo Khanh** (FE) | **Trung bình – Cao** |
| **4** | **Lưu tin yêu thích vào DB thật (`saved_jobs`)** | **Đã có sẵn bảng `saved_jobs(user_id, job_id, saved_at)`** | Thêm API `GET /v1/candidates/saved-jobs`, `POST /v1/candidates/saved-jobs/{jobId}`, `DELETE /v1/candidates/saved-jobs/{jobId}` (`hasRole("CANDIDATE")`). FE chuyển `FavoritesContext` ở API mode từ `localStorage` sang API thật để đồng bộ đa thiết bị. | **Huỳnh Gia Khang** (BE) + **Nguyễn Thông** (FE) | **Trung bình** |
| **5** | **Upload file ảnh thật & Ảnh bìa cá nhân** | `users` có `avatar_url`, **chưa có `cover_image_url`** (`companies` đã có cả 2) | Nếu nhóm muốn upload file ảnh trực tiếp (thay vì nhập URL) + ảnh bìa cá nhân: thêm migration `V9` thêm `users.cover_image_url`, thêm endpoint multipart upload ảnh (`jpg/png/webp`, ≤ 2MB) tái sử dụng cơ chế lưu trữ volume tương tự CV. | **Phúc Khang** (User BE) + **Phạm Ngọc Gia Khang** (Storage) | **Thấp – Mở rộng** |
| **6** | **Đăng nhập OAuth (Google / GitHub)** | Chưa có bảng `oauth_identities` | Cần thêm bảng liên kết OAuth, cấu hình `spring-boot-starter-oauth2-client` và OAuth Client ID/Secret. Đề xuất đưa vào phạm vi mở rộng sau mốc Phase 6 (`02/12`) để không ảnh hưởng tiến độ ghép 3 luồng MVP. | **Cả nhóm chốt** | **Mở rộng sau MVP** |

---

## 3. Câu hỏi cần chốt nhanh trong buổi họp nhóm
1. **Huỳnh Gia Khang:** Xác nhận thống nhất chính sách `GET /v1/jobs/{id}` public cho tin `active` (và chặn `401`/`403` cho tin `draft/paused/closed`) để khách chưa đăng nhập xem được chi tiết tin nhưng bắt đăng nhập khi lưu tin hoặc ứng tuyển?
2. **Phúc Khang:** Trong tuần tới có bổ sung kịp `RegisterRequest` (`fullName`, `phone`) và `POST /v1/users/me/password` (cùng 3 endpoint OTP trên bảng `password_reset_tokens`) không để FE nối đồng loạt?
3. **Nguyễn Thông:** Thống nhất bổ sung ô `avatarUrl` vào `ApiProfileEditor.jsx` (Ứng viên) tương tự `ProfileView.jsx` (HR) để đồng bộ Avatar trên Header cho cả 2 vai trò?
