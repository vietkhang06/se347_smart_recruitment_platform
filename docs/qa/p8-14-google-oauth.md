# P8-14 — Google OAuth trên QA

## Tạo OAuth client cho QA cục bộ

1. Trong [Google Cloud Console](https://console.cloud.google.com/), tạo hoặc chọn project dành cho QA. Mở **Google Auth Platform → Branding**, điền tên ứng dụng, email hỗ trợ và email liên hệ. Chọn **External** nếu dùng tài khoản Gmail, giữ **Testing** và thêm các tài khoản thử nghiệm ở **Audience → Test users → Add users**. MatchaJob yêu cầu `openid`, `email` và `profile`. [Hướng dẫn thiết lập OAuth consent](https://developers.google.com/workspace/guides/configure-oauth-consent)
2. Mở **Clients → Create client**, chọn **Web application**. Thêm **Authorized JavaScript origins** là `http://localhost:48842` và **Authorized redirect URIs** là `http://localhost:48842/auth/google/callback`. Dùng đúng `localhost` và cổng này khi mở frontend. [Hướng dẫn tạo OAuth client](https://developers.google.com/identity/protocols/oauth2/web-server#creatingcred)
3. Điền `GOOGLE_CLIENT_ID` và `GOOGLE_CLIENT_SECRET` của client vừa tạo vào `.env.p8-14.local` ở thư mục gốc. Nếu file chưa có, sao chép `.env.example` rồi đặt `FRONTEND_HOST_PORT=48842`, `BACKEND_HOST_PORT=48841`, `VITE_API_BASE_URL=http://localhost:48841/api`, `APP_CORS_ALLOWED_ORIGINS=http://localhost:48842` và `GOOGLE_REDIRECT_URI=http://localhost:48842/auth/google/callback`. File này được Git bỏ qua. Overlay [compose.p8-14-qa.yaml](../../scripts/compose.p8-14-qa.yaml) cấu hình frontend và backend dùng cùng client ID và callback. Client secret chỉ đi vào backend và tự liên kết email được tắt.
4. Khởi động Docker Desktop, rồi chạy lệnh sau từ thư mục gốc. Mở [frontend QA](http://localhost:48842) sau khi Compose báo sẵn sàng.

```powershell
docker compose --env-file .env.p8-14.local -p matchajob-p8-14-test -f compose.yaml -f scripts/compose.p8-14-qa.yaml up -d --build --wait
```

## Kết quả kiểm thử

35 test frontend, 5 test đơn vị backend và 4 test tích hợp backend đã qua. Backend chạy với PostgreSQL QA và máy chủ Google mô phỏng trong test. Build frontend thành công. Compose validation với cấu hình tổng hợp xác nhận cổng chỉ mở trên localhost, client ID và callback khớp, secret chỉ vào backend và email linking tắt. Compose từ chối chạy khi bỏ trống biến OAuth bắt buộc.

| Ca | Bằng chứng tự động | Dữ liệu cần cho lượt Google thật |
| --- | --- | --- |
| Candidate mới | Đổi code qua endpoint PKCE mô phỏng, kiểm tra tên, vai trò và profile qua DB và `GET /api/v1/users/me`. Đăng nhập lại giữ cùng ID, tên và vai trò. | Google Test User mới, mở luồng đăng ký Candidate. |
| Employer mới | Đổi code qua endpoint PKCE mô phỏng, kiểm tra tên và vai trò ở `GET /api/v1/users/me`. Không tạo CandidateProfile cho Employer. | Google Test User khác, mở luồng đăng ký Employer. |
| Email đã tồn tại | API trả `409 GOOGLE_EMAIL_COLLISION`. Tài khoản local giữ ID, tên, vai trò, nhà cung cấp đăng nhập và `google_sub`; frontend hiển thị lỗi và không lưu JWT. | Google Test User có email trùng với tài khoản local đã xác minh trong DB QA. |
| Hủy hoặc callback sai `state` | Frontend hiển thị lỗi và cho phép quay lại đăng nhập. Không gọi API đổi code hoặc tạo phiên mới. Callback hủy xóa dữ liệu OAuth đang chờ. | Trình duyệt QA với phiên đăng nhập mới và OAuth client đã cấu hình. |

**Google thật chưa chạy** vì chưa có OAuth client và tài khoản thử nghiệm được cấu hình trên project Google QA.
