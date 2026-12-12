# MatchaJob — Google OAuth / OIDC Runbook (P7-13)

> **Mục tiêu:** Hướng dẫn cấu hình, vận hành và kiểm thử đăng nhập Google (`POST /api/v1/auth/google`) độc lập hoàn toàn với SMTP/OTP.

---

## 1. Kiến trúc Flow đã chọn

1. **Flow hỗ trợ ở Backend (`GoogleAuthController` + `GoogleAuthService` + `JwksGoogleIdentityVerifier`):**
   - **Option A (GIS / OIDC ID Token + Nonce):** Frontend dùng Google Identity Services lấy `id_token` (kèm `nonce`), gửi `POST /api/v1/auth/google` với `{ "id_token": "...", "nonce": "...", "role": "CANDIDATE" | "EMPLOYER", "full_name": "..." }`.
   - **Option B (Authorization Code + PKCE):** Frontend redirect tới Google OAuth với `code_challenge` + `state`, nhận `code` ở callback, gửi `POST /api/v1/auth/google` với `{ "code": "...", "code_verifier": "...", "redirect_uri": "...", "state": "...", "role": "..." }`. Backend tự gọi `https://oauth2.googleapis.com/token` để đổi `id_token`.
2. **Xác thực Token tại Backend:**
   - Tải & cache RSA Public Keys từ Google JWKS (`https://www.googleapis.com/oauth2/v3/certs`) theo `kid`.
   - Kiểm tra chữ ký **RS256**, `iss` (`https://accounts.google.com` hoặc `accounts.google.com`), `aud == GOOGLE_CLIENT_ID`, `exp > now`, `email_verified == true`, và `nonce` (nếu có).
3. **Quy tắc Identity & Collision:**
   - Nhận diện ổn định bằng `users.google_sub` (không dùng email làm khóa nhận diện lâu dài).
   - Nếu `google_sub` đã tồn tại $\rightarrow$ đăng nhập lại ngay (cập nhật `last_login_at`).
   - Nếu `google_sub` chưa có nhưng `email` đã tồn tại $\rightarrow$ mặc định trả **409 `GOOGLE_EMAIL_COLLISION`** để tránh chiếm tài khoản local (chỉ tự động liên kết `hybrid` nếu `APP_AUTH_GOOGLE_ALLOW_VERIFIED_EMAIL_LINK=true`, tài khoản đã `is_verified=true` và không phải `admin`).
   - Nếu là user mới $\rightarrow$ tạo `User` (`auth_provider='google'`, `is_verified=true`, `status='active'`) + `CandidateProfile` (nếu `role='candidate'`) trong **cùng `@Transactional`**. Từ chối `ADMIN` với `400 INVALID_REGISTRATION_ROLE`.

---

## 2. Cấu hình Google Cloud Console (OAuth Client)

1. Truy cập Google Cloud Console $\rightarrow$ **APIs & Services $\rightarrow$ OAuth consent screen**:
   - User Type: **External** (trạng thái **Testing**).
   - Scopes: `openid`, `email`, `profile`.
   - Thêm danh sách **Test users** (email Gmail thật dùng để QA).
2. Vào **Credentials $\rightarrow$ Create Credentials $\rightarrow$ OAuth client ID $\rightarrow$ Web application**:
   - **Authorized JavaScript origins:**
     - `http://localhost:5173`
     - `http://127.0.0.1:5173`
     - *(thêm origin RC/staging nếu triển khai lên host)*
   - **Authorized redirect URIs (cho flow PKCE):**
     - `http://localhost:5173/auth/google/callback`
     - `http://127.0.0.1:5173/auth/google/callback`

---

## 3. Biến Môi trường Mẫu (`.env` cục bộ — Không commit secret thật)

```dotenv
GOOGLE_OAUTH_ENABLED=true
GOOGLE_CLIENT_ID=replace_with_google_oauth_client_id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=replace_with_google_oauth_client_secret
GOOGLE_REDIRECT_URI=http://localhost:5173/auth/google/callback
GOOGLE_ALLOW_VERIFIED_EMAIL_LINK=false
```

- Khi `APP_MAIL_ENABLED=false` (tắt SMTP), `POST /api/v1/auth/google` vẫn chạy **độc lập hoàn toàn**, tạo user đã xác thực (`is_verified=true`, `status='active'`) và trả JWT ngay.

---

## 4. Kiểm thử & Xử lý khi Thiếu Quyền

1. **Kiểm thử Tự động (Automated JWKS + RS256 IT):**
   - `GoogleOAuthIT` dựng mock JWKS endpoint cục bộ ký RS256 thật để xác minh: người dùng mới (`CANDIDATE`/`EMPLOYER`) + `GET /v1/users/me` giữ đúng `full_name`, đăng nhập lại theo `google_sub`, collision email (`409`), token sai chữ ký/hết hạn/sai `aud`/sai `iss`/`email_verified=false` (`401`), từ chối `ADMIN` (`400`), và PKCE code exchange.
2. **Kiểm thử với Google Test User Thật (Manual / RC Verification):**
   - Bật `GOOGLE_OAUTH_ENABLED=true` với `GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET` thật trên môi trường RC, đăng nhập bằng tài khoản nằm trong danh sách **Test users** của OAuth Consent Screen, sau đó gọi `GET /api/v1/users/me` kiểm tra `full_name`, `role`, `email`.
   - **Điều kiện đánh dấu `BLOCKED`:** Nếu chưa được cấp OAuth Client ID/Secret thật hoặc email QA chưa được thêm vào danh sách Google Test Users, các ca kiểm thử với Google Live Server phải ghi trạng thái `BLOCKED` kèm tên tài nguyên/quyền cần cấp (`Google Cloud OAuth Client ID/Secret` + `Test User allowlist`).
