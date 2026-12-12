# MatchaJob – P7-11, P7-12, P7-13, P7-18 & RC Security Handover Report

- **Ngày báo cáo:** 2026-12-11 (Chuẩn bị bàn giao kiểm chéo quyền ngày 12/12)
- **Người thực hiện:** Phúc Khang
- **Nhánh Git:** `feat/auth-role-seed-security-regression-erd`
- **Base SHA:** `8d81b58` (`origin/main`) + working tree (uncommitted RC candidate)
- **Trạng thái bàn giao tổng thể:** **INCOMPLETE** *(Cần chạy `mvnw verify` trên PostgreSQL `5433`, test SMTP/Google Test User thực, chạy FE/AI test runner và xác nhận chéo từ module owners)*

> **Lưu ý về Checklist gốc (`PK-01–12`):** Không tìm thấy tệp checklist `PK-01–12` trong repository (`batch_search` trả 0 kết quả). Các ca `PK-01` đến `PK-12` bên dưới được ánh xạ theo hành vi chuẩn của Auth/OTP/Password/Google/Profile/Media/RBAC/DB-resilience. Không có secret hay token thật nào được ghi vào repository hoặc báo cáo này. `run-security-tests.sh` được giữ nguyên trạng thái untracked và nguyên nội dung.

---

## 1. Tóm tắt Kết quả Thực thi Kiểm thử (Tách riêng Unit/MockMvc & PostgreSQL Runtime)

### 1.1 Backend Surefire Unit & MockMvc Suite (Độc lập DB)

| Bộ kiểm thử | Lệnh thực thi | Kết quả | Trạng thái | Môi trường & SHA |
| :--- | :--- | :--- | :---: | :--- |
| **Full Non-DB Surefire Suite** *(gồm P7-11, P7-12, P7-13, P7-18 unit tests mới)* | `.\mvnw.cmd -B test "-Dtest=!**/*IT*,!**/*IntegrationTest*,!**/JobQueryPerformanceAndStatsTest"` | **498 tests run, 0 failures, 0 errors, 0 skipped** (`BUILD SUCCESS`, 38.724s) | **PASS** | Windows, Java 21, `8d81b58`+WT |
| **Mốc đối chiếu trước đó** | Cùng lệnh trên trước khi thêm 11 unit test mới (`EmailVerificationServiceTest` 4, `GoogleAuthServiceTest` 4, `MediaAndProfileBindingTest` 3) | **487 tests run, 0 failures, 0 errors, 0 skipped** | **PASS** | Windows, Java 21, `8d81b58`+WT |

### 1.2 PostgreSQL Runtime (`*IT`, `*IntegrationTest`, `JobQueryPerformanceAndStatsTest`) & External Pipelines

| Hạng mục | Lệnh đã chạy / Kiểm tra | Kết quả thực tế | Trạng thái | Nguyên nhân / Tài nguyên thiếu |
| :--- | :--- | :--- | :---: | :--- |
| **Failsafe IT (`EmailVerificationOtpIT`)** | `.\mvnw.cmd -B test-compile failsafe:integration-test failsafe:verify "-Dit.test=EmailVerificationOtpIT"` | Exit code `1` (`Tests run: 5, Failures: 0, Errors: 5, Skipped: 0`, `BUILD FAILURE`); `MatchaJobTestHikariPool` lỗi `Connection to localhost:5433 refused` | **BLOCKED** | Không có PostgreSQL (`matchajob_test` trên `5433`) hoặc Docker daemon đang chạy trên máy |
| **Các Failsafe IT khác (`PasswordResetAndSessionIT`, `GoogleOAuthIT`, `ProfileCompanyMediaBindingIT`, `*IT`, `SecurityRouteIntegrationTest`)** | Cấu hình trong `application-test.yml` (`localhost:5433/matchajob_test`) | `Test-NetConnection localhost:5433` = `False`; Docker pipe `//./pipe/dockerDesktopLinuxEngine` không tồn tại | **BLOCKED** | Thiếu PostgreSQL test instance (`5433`) |
| **DB Unit Test (`JobQueryPerformanceAndStatsTest`)** | `.\mvnw.cmd -B test` | `2 errors`: `Connection to localhost:5433 refused` | **BLOCKED** | Thiếu PostgreSQL test instance (`5433`) |
| **Frontend Vitest & AI Worker Pytest** | `npm test -- --run` (frontend); `python -m pytest --version` | `'vitest' is not recognized`; `Python was not found` | **BLOCKED** | `frontend/node_modules` chưa cài; Python chưa cài trên host |
| **Live SMTP Pipeline** | Kiểm tra `.env` | Không có biến `APP_MAIL_ENABLED`, `SMTP_HOST`, `SMTP_USERNAME`, `SMTP_PASSWORD` | **BLOCKED** | Chờ **Gia Khang** cung cấp SMTP test & hộp thư test |
| **Live Google OAuth Test User** | Kiểm tra `.env` & `docs/GOOGLE_OAUTH_RUNBOOK.md` | Không có `GOOGLE_OAUTH_CLIENT_ID` & tài khoản Google Test User | **BLOCKED** | Chờ **Project Owner / QA** cấp OAuth Client & Test User |

---

## 2. Bảng Chi tiết Ca Kiểm thử (`PK-01`–`PK-12` & P7-11/12/13/18)

| Case ID | Phạm vi | Mô tả & Expected | Actual (Unit/MockMvc vs Runtime) | Status | Môi trường & SHA |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **PK-01** | Register (`full_name`) & Login | Đăng ký `CANDIDATE`/`EMPLOYER` lưu `full_name`; chặn `ADMIN` (`400`); login active trả JWT có `tv`; suspended/unverified trả `403`. | **Unit/MockMvc:** `AuthControllerTest` (9/9) + `AuthServiceTest` (20/20) pass.<br>**Runtime PG 5433:** Chưa chạy. | **PASS (Unit) / BLOCKED (Runtime)** | `dev`, `8d81b58`+WT |
| **PK-02** | P7-11 OTP Verify & Resend | OTP hash SHA-256, TTL, cooldown/rate-limit `429`, resend vô hiệu mã cũ, verify tiêu thụ atomic 1 lần kể cả đồng thời. | **Unit:** `EmailVerificationServiceTest` (4/4) pass logic SHA-256, replay `409`, sai `400`, hết hạn `410`, cooldown `429`, resend invalidate cũ.<br>**Runtime PG 5433:** `EmailVerificationOtpIT` lỗi `Connection to localhost:5433 refused` (5 errors). | **PASS (Unit) / BLOCKED (IT)** | `dev`/`test`, `8d81b58`+WT |
| **PK-03** | P7-11 Live SMTP Delivery | Gửi OTP/reset qua pipeline mail thực (`SmtpAuthMailSender`). | `AuthMailSender` (`SmtpAuthMailSender`/`NoopAuthMailSender`) đã triển khai; thiếu `SMTP_*` credentials & hộp thư test. | **BLOCKED** *(Thiếu SMTP creds)* | `N/A`, `8d81b58`+WT |
| **PK-04** | P7-12 Forgot & Reset Password | Generic `200` cho mọi email; reset token hash SHA-256 single-use atomic; rate-limit `429`; tăng `token_version`. | **Unit:** `PasswordManagementServiceTest` (4/4) pass.<br>**Runtime PG 5433:** `PasswordResetAndSessionIT` chưa chạy do thiếu PG `5433`. | **PASS (Unit) / BLOCKED (IT)** | `dev`, `8d81b58`+WT |
| **PK-05** | P7-12 Change Password & Token Revocation | Kiểm tra `currentPassword`, từ chối trùng mật khẩu cũ, tăng `token_version` khiến JWT cũ bị `JwtAuthenticationFilter` từ chối `401`. | **Unit:** `PasswordManagementServiceTest` + `JwtAuthenticationFilterTest` (11/11) pass.<br>**Runtime PG 5433:** `PasswordResetAndSessionIT` bị chặn do thiếu PG `5433`. | **PASS (Unit) / BLOCKED (IT)** | `dev`, `8d81b58`+WT |
| **PK-06** | P7-13 Google OIDC (Code/ID Token) | Xác thực RS256 JWKS, `iss`, `aud`, `exp`, `nonce`/PKCE; chặn email collision (`409`); không tự cấp `ADMIN`; tạo user/profile atomic. | **Unit:** `GoogleAuthServiceTest` (4/4) pass (gồm `JwksGoogleIdentityVerifier` RS256 qua local HTTP JWKS server).<br>**Runtime PG 5433 & Live Google:** `GoogleOAuthIT` & Google Test User bị `BLOCKED`. | **PASS (Unit) / BLOCKED (IT & Live)** | `dev`/`test`, `8d81b58`+WT |
| **PK-07** | P7-18 Name, Profile & Media Binding | Lưu/đọc lại tên User/Profile/Company, bind/clear/replace media (`null` vs omitted), chặn media của người khác (`403`) & privileged fields. | **Unit/MockMvc:** `MediaAndProfileBindingTest` (3/3) + `UserControllerTest` (18/18) + `UserServiceTest` (12/12) + `CompanyControllerTest` (7/7) + `CompanyServiceTest` (15/15) + `CandidateProfileControllerTest` (18/18) + `CandidateProfileServiceTest` (20/20) pass.<br>**Runtime PG 5433:** `ProfileCompanyMediaBindingIT` bị `BLOCKED`. | **PASS (Unit) / BLOCKED (IT)** | `dev`, `8d81b58`+WT |
| **PK-08** | JWT Thiếu / Sai / Hết hạn | Anonymous, malformed, chữ ký giả, token hết hạn bị từ chối `401 application/problem+json`. | **Unit/MockMvc:** `SecurityFilterChainMockMvcTest` #1, #4 + `JwtTokenProviderTest` (9/9) pass. | **PASS** *(Unit/MockMvc)* | `dev`, `8d81b58`+WT |
| **PK-09** | Suspended Account Revocation | Tài khoản bị admin khóa sau khi cấp JWT phải bị từ chối `401` ngay ở request kế tiếp. | **Unit/MockMvc:** `JwtAuthenticationFilterTest` (11/11) + `AdminUserControllerTest` pass. | **PASS** *(Unit/MockMvc)* | `dev`, `8d81b58`+WT |
| **PK-10** | RBAC Cross-Role (Candidate / Employer / Admin) | 0 vượt quyền: Candidate không gọi endpoint Employer/Admin, Employer không gọi Candidate/Admin, non-Admin bị `403`. | **Unit/MockMvc:** `SecurityFilterChainMockMvcTest` #10, `CvSecurityHttpTest`, `AdminUserControllerTest` pass. | **PASS** *(Unit/MockMvc)* | `dev`, `8d81b58`+WT |
| **PK-11** | Ownership / IDOR Protection | Truy cập chéo company/job/application/CV/media bị chặn `403`/`404` theo contract. | **Unit:** `ResourceOwnershipServiceTest` (20/20) + `MediaAndProfileBindingTest` pass. | **PASS** *(Unit)* | `dev`, `8d81b58`+WT |
| **PK-12** | DB Outage & Recovery | Khi DB gián đoạn (`QueryTimeoutException`), filter trả `500 application/problem+json` (không che thành `401`/`403`); khi DB phục hồi, request hợp lệ trả `200 OK`. | **MockMvc:** `SecurityFilterChainMockMvcTest` #5 & #11 pass (`500` -> `200 OK`).<br>**Live PG Instance:** Chưa test tắt/bật PostgreSQL thực do thiếu instance `5433`. | **PASS (MockMvc) / BLOCKED (Live DB)** | `dev`, `8d81b58`+WT |

---

## 3. Tài liệu & Bằng chứng Bàn giao Đã Hoàn thiện

1. **Google OAuth Runbook & Sample Config:** [`docs/GOOGLE_OAUTH_RUNBOOK.md`](../../GOOGLE_OAUTH_RUNBOOK.md), [`.env.example`](../../../.env.example)
2. **Database Migration:** [`V13__p7_auth_otp_oidc_session_media.sql`](../../../backend/src/main/resources/db/migration/V13__p7_auth_otp_oidc_session_media.sql)
3. **Architecture & Security Docs (đã đồng bộ `V13` & `tv`):**
   - [`docs/ERD_v2.md`](../../ERD_v2.md)
   - [`docs/SECURITY_RBAC_AND_JWT_FLOW.md`](../../SECURITY_RBAC_AND_JWT_FLOW.md)
   - [`docs/Auth_API_Contract_v2.md`](../../Auth_API_Contract_v2.md)
4. **Full RC Contract Matrix & Mismatch Register:** [`docs/contracts/RC_CONTRACT_MATRIX.md`](../../contracts/RC_CONTRACT_MATRIX.md)
5. **Unit Tests Bổ sung cho P7:**
   - [`EmailVerificationServiceTest.java`](../../../backend/src/test/java/com/matchajob/auth/service/EmailVerificationServiceTest.java)
   - [`GoogleAuthServiceTest.java`](../../../backend/src/test/java/com/matchajob/auth/google/GoogleAuthServiceTest.java)
   - [`MediaAndProfileBindingTest.java`](../../../backend/src/test/java/com/matchajob/media/service/MediaAndProfileBindingTest.java)

---

## 4. Danh sách Blocker & Checklist Hỗ trợ Kiểm chéo Ngày 12/12 (Gia Khang / Owners)

| Mục | Tài nguyên / Điều kiện còn thiếu | Owner hỗ trợ | Ca bị ảnh hưởng |
| :--- | :--- | :--- | :--- |
| **BL-01** | PostgreSQL `matchajob_test` trên `localhost:5433` (hoặc Docker Desktop) để chạy `.\mvnw.cmd -B verify` | DevOps / Gia Khang (RC Env) | `EmailVerificationOtpIT`, `PasswordResetAndSessionIT`, `GoogleOAuthIT`, `ProfileCompanyMediaBindingIT`, `JobQueryPerformanceAndStatsTest`, toàn bộ `*IT` |
| **BL-02** | Biến môi trường SMTP thực (`APP_MAIL_ENABLED=true`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`) + hộp thư test | Gia Khang (Mail Pipeline) | `PK-03` (nhận email OTP/reset thật) |
| **BL-03** | Google Cloud OAuth 2.0 Web Client ID (`GOOGLE_OAUTH_CLIENT_ID`) + Authorized Origins/Redirect URIs + tài khoản Google Test User | Project Owner / QA | `PK-06` (Google OIDC E2E thật + `GET /api/v1/users/me` sau reload) |
| **BL-04** | Cài `frontend/node_modules` (`npm test`) & Python `pytest` (`ai-worker/tests`) trên môi trường RC | FE / AI Owners | Fixture verification cho FE & AI Worker |
| **BL-05** | Xác nhận chéo Producer/Consumer cho các module ngoài P7-11/12/13/18 và kiểm chéo quyền Candidate / Employer / Admin trên RC | BE/AI/FE Owners + Gia Khang (12/12) | Chốt `RC_CONTRACT_MATRIX.md` trước merge |

---

## 5. Nội dung PR Đề xuất (Sẵn sàng Review)

- **Branch:** `feat/auth-role-seed-security-regression-erd` -> `main`
- **PR Title:** `feat(auth,security,docs): implement P7-11/12/13/18 OTP, session revocation, Google OIDC, media binding & RC contract matrix`
- **PR Description:**
  - **P7-11:** Thêm `email_verification_otps` (`V13`), `EmailVerificationService` (SHA-256 OTP hash, TTL, cooldown, rate limit `429`, atomic single-use consume, invalidate OTP cũ khi resend), tích hợp `AuthMailSender` (`SmtpAuthMailSender` / `NoopAuthMailSender`), đồng bộ `frontend/src/services/authService.js` và bổ sung `EmailVerificationServiceTest`.
  - **P7-12:** Thêm `users.token_version` + claim `tv` trong `JwtTokenProvider` và kiểm tra trong `JwtAuthenticationFilter` để thu hồi tức thì JWT cũ khi `reset-password` hoặc `change-password`; tiêu thụ reset token atomic trong `PasswordResetTokenRepository` + rate limit `429`.
  - **P7-13:** Triển khai `POST /api/v1/auth/google` (`JwksGoogleIdentityVerifier`, `GoogleAuthService`) hỗ trợ ID Token (RS256 JWKS, `iss`/`aud`/`exp`/`nonce`) & Auth Code + PKCE, chặn collision email (`409`), không cấp `ADMIN` từ client, kèm [`docs/GOOGLE_OAUTH_RUNBOOK.md`](../../GOOGLE_OAUTH_RUNBOOK.md) và `GoogleAuthServiceTest`.
  - **P7-18 & RC Matrix:** Thêm `media_assets` (`MediaController`), hỗ trợ bind/clear/replace media + kiểm tra ownership cho User/Company (`MediaAndProfileBindingTest`), cập nhật `ERD_v2.md`, `SECURITY_RBAC_AND_JWT_FLOW.md`, `Auth_API_Contract_v2.md`, tạo [`docs/contracts/RC_CONTRACT_MATRIX.md`](../../contracts/RC_CONTRACT_MATRIX.md) và [`docs/qa/security-regression/p7-rc-handover-report.md`](./p7-rc-handover-report.md).
  - **Verification:** Surefire non-DB suite pass **498/498** (`0 failures, 0 errors, 0 skipped`). Các suite `*IT` (PostgreSQL `5433`), `JobQueryPerformanceAndStatsTest`, live SMTP và live Google Test User đang `BLOCKED` do thiếu hạ tầng/credentials trên máy local; RC giữ trạng thái **INCOMPLETE**.
