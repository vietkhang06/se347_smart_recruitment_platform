# MatchaJob – P7-11, P7-12, P7-13, P7-18 & RC Security Handover Report

- **Ngày báo cáo:** 2026-12-15 (Cập nhật xử lý `[P1]` re-review PR #70: session concurrency, Google OAuth FE & rate-limit proxy trust)
- **Người thực hiện:** Phúc Khang
- **Nhánh Git:** Local `feat/auth-role-seed-security-regression-erd` / Remote `feat/p7-auth-otp-oidc-media-rc`
- **Chuỗi Commit & Diff Audit:**
  - Base `origin/main`: `a70a007` (đã merge `origin/main` PR #69 tại `7b56357`)
  - Mốc P7 trước đó: `66f92e3` -> `3238819` -> `83020da` -> `c5bc049` -> `64ca980`
- **PR hiện tại:** [PR #70](https://github.com/vietkhang06/se347_smart_recruitment_platform/pull/70) (base `main`)
- **Trạng thái bàn giao tổng thể:** **INCOMPLETE** *(Unit/Fixture/PostgreSQL 16 IT đã **PASS**; còn thiếu Live SMTP `PK-03`, Live Google Test User `PK-06`, xác nhận chéo Producer/Consumer trong `RC_CONTRACT_MATRIX.md`, và thống nhất tích hợp liên module PR #67 / #73)*

> **Lưu ý về Checklist gốc (`PK-01–12`):** Không tìm thấy tệp checklist `PK-01–12` trong repository (`batch_search` trả 0 kết quả). Các ca `PK-01` đến `PK-12` bên dưới được ánh xạ theo hành vi chuẩn của Auth/OTP/Password/Google/Profile/Media/RBAC/DB-resilience. Không có secret hay token thật nào được ghi vào repository hoặc báo cáo này. `run-security-tests.sh` được giữ nguyên trạng thái untracked và nguyên nội dung.

---

## 1. Tóm tắt Kết quả Thực thi Kiểm thử (Tách riêng Unit/MockMvc & PostgreSQL Runtime)

### 1.1 Backend Surefire Unit & MockMvc Suite (Độc lập DB)

| Bộ kiểm thử | Lệnh thực thi | Kết quả | Trạng thái | Môi trường & SHA |
| :--- | :--- | :--- | :---: | :--- |
| **Full Non-DB Surefire Suite** *(gồm P7-11, P7-12, P7-13, P7-18 & `AuthRateLimiterTest`)* | `.\mvnw.cmd -B test "-Dtest=!**/*IT*,!**/*IntegrationTest*,!**/JobQueryPerformanceAndStatsTest"` | **509 tests run, 0 failures, 0 errors, 0 skipped** (`BUILD SUCCESS`) | **PASS** | Windows, Java 21, `64ca980`+WT |
| **Mốc đối chiếu trước đó** | Cùng lệnh trên trước khi thêm 11 unit test mới (`EmailVerificationServiceTest` 4, `GoogleAuthServiceTest` 4, `MediaAndProfileBindingTest` 3) | **487 tests run, 0 failures, 0 errors, 0 skipped** | **PASS** | Windows, Java 21, `8d81b58`+WT |

### 1.2 PostgreSQL 16 Runtime (`mvn -B verify`), FE, AI Worker & External Pipelines

| Hạng mục | Lệnh đã chạy / Nguồn kiểm chứng | Kết quả thực tế | Trạng thái | Môi trường & SHA |
| :--- | :--- | :--- | :---: | :--- |
| **CI Backend Surefire + DB Unit (`mvn -B verify`)** | GitHub Actions `Demo checks #48951531556` (Job `150559683884`) | **500 tests run, 0 failures, 0 errors, 0 skipped** (gồm `JobQueryPerformanceAndStatsTest` 2/2) | **PASS** | Ubuntu + `pgvector/pgvector:pg16`, `66f92e3` |
| **CI Backend Failsafe PostgreSQL 16 (`mvn -B verify`)** | GitHub Actions `Demo checks #48951531556` (Job `150559683884`) | **238 tests run, 0 failures, 0 errors, 0 skipped** (`BUILD SUCCESS`): `EmailVerificationOtpIT` (5/5), `PasswordResetAndSessionIT` (4/4), `GoogleOAuthIT` (4/4), `ProfileCompanyMediaBindingIT` (2/2), cùng toàn bộ `*IT` | **PASS** | Ubuntu + `pgvector/pgvector:pg16`, `66f92e3` |
| **Frontend Lint, Vitest & Build (Local)** | `npm run lint && npm test && npm run build` | **Local:** `37/37` files, `279/279` tests PASS, `vite build` 1.11s | **PASS** | Local Node, `64ca980`+WT |
| **AI Worker Pytest (CI)** | `pytest -q tests` (`AI_PROVIDER=deterministic`) | **98 passed, 2 warnings in 1.03s** (máy local Windows không cài Python) | **PASS** *(CI)* | CI Python 3.11 (`150559683675`), `66f92e3` |
| **Compose Config** | `docker compose --env-file .env.example config -q` | **PASS** (5s, Job `150559683945`) | **PASS** | CI (`66f92e3`) |
| **Local PostgreSQL `5433` Failsafe** | `.\mvnw.cmd -B test-compile failsafe:integration-test failsafe:verify "-Dit.test=EmailVerificationOtpIT"` | Exit code `1`: `Connection to localhost:5433 refused` (máy local không có Docker/PostgreSQL; đã gỡ blocker bằng CI PostgreSQL 16 ở trên) | **BLOCKED (Local) / PASS (CI)** | Local Windows |
| **Live SMTP Pipeline** | Kiểm tra `.env` | Không có biến `APP_MAIL_ENABLED`, `SMTP_HOST`, `SMTP_USERNAME`, `SMTP_PASSWORD` | **BLOCKED** | Chờ **Gia Khang** cấp SMTP test & hộp thư test |
| **Live Google OAuth Test User** | Kiểm tra `.env` & `docs/GOOGLE_OAUTH_RUNBOOK.md` | Không có `GOOGLE_OAUTH_CLIENT_ID` & tài khoản Google Test User | **BLOCKED** | Chờ **Project Owner / QA** cấp OAuth Client & Test User |

### 1.3 Lỗi Phát hiện & Đã Sửa qua CI PostgreSQL 16

1. `b0fe711` — [MatchaJobApplication.java](../../../backend/src/main/java/com/matchajob/MatchaJobApplication.java): bổ sung `"com.matchajob.media"` vào `@EntityScan` và `@EnableJpaRepositories` để khắc phục `NoSuchBeanDefinitionException: MediaAssetRepository`.
2. `66f92e3` — [EmailVerificationService.java](../../../backend/src/main/java/com/matchajob/auth/service/EmailVerificationService.java): thêm `noRollbackFor = {OtpInvalidException.class, RateLimitExceededException.class}` trên `verifyOtp` để `incrementAttemptCount` không bị rollback khi ném `400`.
3. `66f92e3` — [MediaAsset.java](../../../backend/src/main/java/com/matchajob/media/model/MediaAsset.java): bỏ `@GeneratedValue(strategy = GenerationType.UUID)` để giữ nguyên `assetId` khớp với `public_url`.
4. `66f92e3` — [UserService.java](../../../backend/src/main/java/com/matchajob/user/service/UserService.java): ưu tiên `avatar_url` khi payload JSON có đồng thời `avatar_media_id: null` và `avatar_url` non-null (`AdminAndUserHttpE2EIT`).
5. `2026-12-15` (Re-review `[P1]` hardening trên PR #70):
   - **Session revocation & stale update:** Thêm `@DynamicUpdate` trên `User`, khóa `pg_advisory_xact_lock` và gộp cập nhật `password_hash`, `auth_provider` (`google` -> `hybrid`), `token_version + 1` vào một atomic `@Modifying` query (`updatePasswordAndIncrementTokenVersionAtomically`), bổ sung end-to-end concurrency IT (`login` vs `change-password`, `reset-password` vs `change-password`).
   - **Google OAuth FE & Compose:** Chống double-execution dưới `React.StrictMode` bằng in-flight promise cache theo `code:state` trong `authService.completeGoogleOAuthCallback`, nối `EmployerRegisterFlow` với `startGoogleOAuth({ role: "EMPLOYER", redirect: "/employer" })` + lưu nháp onboarding, và truyền `VITE_GOOGLE_CLIENT_ID` / `VITE_GOOGLE_REDIRECT_URI` trong `compose.yaml` & `.env.example`.
   - **Rate limiting:** Áp dụng hard-cap `maxBuckets` (ưu tiên evict bucket 1-hit LRU và fail-closed khi toàn bộ slot đều đang active multi-hit) cùng cấu hình `app.security.trusted-proxies` (`APP_TRUSTED_PROXIES`) để chống giả mạo `X-Forwarded-For`.

---

## 2. Bảng Chi tiết Ca Kiểm thử (`PK-01`–`PK-12` & P7-11/12/13/18)

| Case ID | Phạm vi | Mô tả & Expected | Actual (Unit/MockMvc vs Runtime) | Status | Môi trường & SHA |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **PK-01** | Register (`full_name`) & Login | Đăng ký `CANDIDATE`/`EMPLOYER` lưu `full_name`; chặn `ADMIN` (`400`); login active trả JWT có `tv`; suspended/unverified trả `403`. | **Unit/MockMvc:** `AuthControllerTest` (9/9) + `AuthServiceTest` (20/20) pass.<br>**CI PG 16 (`#48951531556`):** `ProfileCompanyMediaBindingIT` & `AdminAndUserHttpE2EIT` pass. | **PASS** | `dev`/`test`, `66f92e3` |
| **PK-02** | P7-11 OTP Verify & Resend | OTP hash SHA-256, TTL, cooldown/rate-limit `429`, resend vô hiệu mã cũ, verify tiêu thụ atomic 1 lần kể cả đồng thời. | **Unit:** `EmailVerificationServiceTest` (4/4) pass.<br>**CI PG 16 (`#48951531556`):** `EmailVerificationOtpIT` (**5/5 PASS**, gồm wrong-attempt `429`, expired `410`, replay `409`, resend cooldown & invalidate cũ). | **PASS** *(Unit + CI PG 16 IT)* | `test`, `66f92e3` |
| **PK-03** | P7-11 Live SMTP Delivery | Gửi OTP/reset qua pipeline mail thực (`SmtpAuthMailSender`). | `AuthMailSender` (`SmtpAuthMailSender`/`NoopAuthMailSender`) đã triển khai; thiếu `SMTP_*` credentials & hộp thư test. | **BLOCKED** *(Thiếu SMTP creds)* | `N/A`, `66f92e3` |
| **PK-04** | P7-12 Forgot & Reset Password | Generic `200` cho mọi email; reset token hash SHA-256 single-use atomic; rate-limit `429`; tăng `token_version`. | **Unit:** `PasswordManagementServiceTest` (4/4) pass.<br>**CI PG 16 (`#48951531556`):** `PasswordResetAndSessionIT` (**4/4 PASS**, gồm concurrent reset race 1 thắng/1 thua). | **PASS** *(Unit + CI PG 16 IT)* | `test`, `66f92e3` |
| **PK-05** | P7-12 Change Password & Token Revocation | Kiểm tra `currentPassword`, từ chối trùng mật khẩu cũ, tăng `token_version` khiến JWT cũ bị `JwtAuthenticationFilter` từ chối `401`. | **Unit:** `PasswordManagementServiceTest` + `JwtAuthenticationFilterTest` (11/11) pass.<br>**CI PG 16 (`#48951531556`):** `PasswordResetAndSessionIT` (**4/4 PASS** xác nhận JWT cũ nhận `401` sau reset/change). | **PASS** *(Unit + CI PG 16 IT)* | `test`, `66f92e3` |
| **PK-06** | P7-13 Google OIDC (Code/ID Token) | Xác thực RS256 JWKS, `iss`, `aud`, `exp`, `nonce`/PKCE; chặn email collision (`409`); không tự cấp `ADMIN`; tạo user/profile atomic. | **Unit + CI PG 16 IT (`#48951531556`):** `GoogleAuthServiceTest` (4/4) & `GoogleOAuthIT` (**4/4 PASS** với mock JWKS).<br>**Live Google Test User:** Thiếu `GOOGLE_OAUTH_CLIENT_ID` & Test User thật. | **PASS (IT) / BLOCKED (Live Google)** | `test`, `66f92e3` |
| **PK-07** | P7-18 Name, Profile & Media Binding | Lưu/đọc lại tên User/Profile/Company, bind/clear/replace media (`null` vs omitted), chặn media của người khác (`403`) & privileged fields. | **Unit + CI PG 16 IT (`#48951531556`):** `MediaAndProfileBindingTest` (3/3), User/Company/Candidate unit suites & `ProfileCompanyMediaBindingIT` (**2/2 PASS**), `AdminAndUserHttpE2EIT` (**PASS**). | **PASS** *(Unit + CI PG 16 IT)* | `test`, `66f92e3` |
| **PK-08** | JWT Thiếu / Sai / Hết hạn | Anonymous, malformed, chữ ký giả, token hết hạn bị từ chối `401 application/problem+json`. | **Unit/MockMvc + CI PG 16 IT (`#48951531556`):** `SecurityFilterChainMockMvcTest` #1/#4, `JwtTokenProviderTest` (9/9), `SecurityRouteIntegrationTest` pass. | **PASS** | `test`, `66f92e3` |
| **PK-09** | Suspended Account Revocation | Tài khoản bị admin khóa sau khi cấp JWT phải bị từ chối `401` ngay ở request kế tiếp. | **Unit/MockMvc + CI PG 16 IT (`#48951531556`):** `JwtAuthenticationFilterTest` (11/11) & `AdminAndUserHttpE2EIT` pass. | **PASS** | `test`, `66f92e3` |
| **PK-10** | RBAC Cross-Role (Candidate / Employer / Admin) | 0 vượt quyền: Candidate không gọi endpoint Employer/Admin, Employer không gọi Candidate/Admin, non-Admin bị `403`. | **Unit/MockMvc + CI PG 16 IT (`#48951531556`):** `SecurityFilterChainMockMvcTest` #10, `CvSecurityHttpTest`, `SecurityRouteIntegrationTest`, `InterviewSecurityIT`, `RecruitmentRouteSecurityIT` pass. | **PASS** | `test`, `66f92e3` |
| **PK-11** | Ownership / IDOR Protection | Truy cập chéo company/job/application/CV/media bị chặn `403`/`404` theo contract. | **Unit + CI PG 16 IT (`#48951531556`):** `ResourceOwnershipServiceTest` (20/20), `MediaAndProfileBindingTest` (3/3), `CompanyOwnershipSecurityIT` (6/6), `ProfileCompanyMediaBindingIT` pass. | **PASS** | `test`, `66f92e3` |
| **PK-12** | DB Outage & Recovery | Khi DB gián đoạn (`QueryTimeoutException`), filter trả `500 application/problem+json` (không che thành `401`/`403`); khi DB phục hồi, request hợp lệ trả `200 OK`. | **MockMvc:** `SecurityFilterChainMockMvcTest` #5 & #11 pass (`500` -> `200 OK`).<br>**Live PG Instance:** Chưa test tắt/bật container PostgreSQL thực trên local. | **PASS (MockMvc) / BLOCKED (Live DB)** | `dev`, `66f92e3` |

---

## 3. Tài liệu & Bằng chứng Bàn giao Đã Hoàn thiện

1. **Google OAuth Runbook & Sample Config:** [`docs/GOOGLE_OAUTH_RUNBOOK.md`](../../GOOGLE_OAUTH_RUNBOOK.md), [`.env.example`](../../../.env.example)
2. **Database Migration:** [`V14__p7_auth_otp_oidc_session_media.sql`](../../../backend/src/main/resources/db/migration/V14__p7_auth_otp_oidc_session_media.sql) *(`V13` dành cho PR #67 `V13__media_objects.sql`)*
3. **Architecture & Security Docs (đã đồng bộ `V14` & `tv`):**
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
| **BL-01** | `PK-03` Live SMTP Delivery: cần `APP_MAIL_ENABLED=true`, `SPRING_MAIL_HOST`, `SPRING_MAIL_PORT`, `SPRING_MAIL_USERNAME`, `SPRING_MAIL_PASSWORD` + hộp thư test | Gia Khang (Mail Pipeline) | `PK-03` (verify/resend OTP & forgot password qua SMTP thật; ghi `request_id`/`mail_id`, che OTP/reset link/creds) |
| **BL-02** | `PK-06` Live Google OAuth E2E: cần `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `VITE_GOOGLE_CLIENT_ID` + Authorized Origins/Redirect URIs + tài khoản Google Test User | Project Owner / QA | `PK-06 Live` theo [`GOOGLE_OAUTH_RUNBOOK.md`](../../GOOGLE_OAUTH_RUNBOOK.md) (xác nhận tạo user/profile, login lại cùng `google_sub`, tên trên `GET /api/v1/users/me` sau reload; tách riêng với `GoogleOAuthIT` 4/4 PASS trên CI) |
| **BL-03** | Xác nhận chéo Producer/Consumer theo từng owner & đóng mismatch **MM-03**, **MM-05** (phối hợp VK-09) | BE/AI/FE Owners + Việt Khang + Gia Khang | Chốt `RC_CONTRACT_MATRIX.md` trước khi bỏ trạng thái `INCOMPLETE` |

---

## 5. Draft PR Đề xuất (Base: `main` ← Head: `feat/p7-auth-otp-oidc-media-rc`)

- **PR Title:** `feat(auth,security,docs): implement P7-11/12/13/18 OTP, session revocation, Google OIDC, media binding & RC handover`
- **PR Description (Ready to paste):**
  ```markdown
  ## Summary (P7-11, P7-12, P7-13, P7-18)
  - **P7-11 (Email OTP Verify & Resend):** Added `email_verification_otps` (`V14`), `EmailVerificationService` (SHA-256 OTP hash, TTL, cooldown, rate limit `429`, `noRollbackFor` on wrong-attempt counter, atomic single-use consumption, invalidate prior OTPs on resend), `AuthMailSender` (`SmtpAuthMailSender` / `NoopAuthMailSender`), and aligned `frontend/src/services/authService.js`.
  - **P7-12 (Forgot/Reset/Change Password & Session Revocation):** Added `users.token_version` + JWT `tv` claim check in `JwtTokenProvider` and `JwtAuthenticationFilter` for instant revocation of prior JWTs on password reset/change, atomic single-use reset token consumption, and rate limit `429`.
  - **P7-13 (Google OAuth/OIDC):** Added `POST /api/v1/auth/google` (`GoogleAuthService`, `JwksGoogleIdentityVerifier` verifying RS256 JWKS, `iss`, `aud`, `exp`, `nonce`/PKCE), email collision guard (`409`), client `ADMIN` role rejection (`400`), transactional user/profile creation, and `docs/GOOGLE_OAUTH_RUNBOOK.md`.
  - **P7-18 & RC Docs:** Added `media_assets` (`MediaController`, `MediaService`), registered `com.matchajob.media` in `MatchaJobApplication`, enabled User/Company media bind/replace/clear + ownership checks (`UserService`, `CompanyService`), updated `ERD_v2.md`, `SECURITY_RBAC_AND_JWT_FLOW.md`, `Auth_API_Contract_v2.md`, and added `docs/contracts/RC_CONTRACT_MATRIX.md` & `docs/qa/security-regression/p7-rc-handover-report.md`.

  ## Verification & CI Evidence
  - **CI (`Demo checks` on code SHA `66f92e3`):** https://github.com/vietkhang06/se347_smart_recruitment_platform/actions/runs/48951531556 (**4/4 PASS**)
    - `backend` (`mvn -B verify` on `pgvector/pgvector:pg16`): Surefire **500/500 PASS** (incl. `JobQueryPerformanceAndStatsTest` 2/2), Failsafe **238/238 PASS** (`EmailVerificationOtpIT` 5/5, `PasswordResetAndSessionIT` 4/4, `GoogleOAuthIT` 4/4, `ProfileCompanyMediaBindingIT` 2/2, plus all security/ownership/concurrency `*IT`).
    - `frontend`: `npm ci && npm run lint && npm test` (**33/33 files, 258/258 tests PASS** locally; **33/33 files PASS** on CI) + `npm run build` PASS.
    - `ai-worker`: `pytest -q tests` (`AI_PROVIDER=deterministic`) **98 passed, 2 warnings**.
    - `compose-config`: `docker compose --env-file .env.example config -q` PASS.
  - **CI (`Demo checks` on docs SHA `3238819`):** https://github.com/vietkhang06/se347_smart_recruitment_platform/actions/runs/48951842740 (**4/4 PASS**)

  ## Open / Blocked Items (RC Status: INCOMPLETE)
  - `PK-03` Live SMTP delivery: **BLOCKED** pending `SPRING_MAIL_*` test credentials & test mailbox (Gia Khang).
  - `PK-06` Live Google OAuth Test User E2E: **BLOCKED** pending `GOOGLE_CLIENT_ID` & Google Test User (Project Owner / QA).
  - Cross-module `RC_CONTRACT_MATRIX.md` sign-offs (`Pending confirmation` by module owners & VK-09).
  ```
