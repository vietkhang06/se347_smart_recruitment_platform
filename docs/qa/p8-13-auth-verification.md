# P8-13 — Xác minh email và thu hồi phiên sau reset

## Cấu hình QA cục bộ

Compose mặc định tắt xác minh email và SMTP của Auth. Profile `qa-mail` chạy Mailpit. Overlay [compose.p8-13-qa.yaml](../../scripts/compose.p8-13-qa.yaml) bật xác minh email, nối `AuthMailSender` với Mailpit, tắt `dev_reset_path` và giới hạn cổng API ở localhost. Biến `MAIL_FRONTEND_BASE_URL` đặt origin của liên kết reset trong email và mặc định là `http://localhost:5173`.

Từ thư mục gốc, dùng file env QA riêng hoặc `.env.example` cho project local cô lập. Đặt các cổng trong file env QA nếu cổng mặc định đang được sử dụng.

```powershell
docker compose --env-file .env.example -p matchajob-p8-13-test -f compose.yaml -f scripts/compose.p8-13-qa.yaml --profile qa-mail config -q
docker compose --env-file .env.example -p matchajob-p8-13-test -f compose.yaml -f scripts/compose.p8-13-qa.yaml --profile qa-mail up -d --build --wait backend
```

## Phạm vi và bằng chứng

Kiểm thử trên working tree P8-13 dựa trên `b62c04bb238d`, với PostgreSQL 16 và Mailpit trong project Docker cục bộ riêng. Kết quả Maven mục tiêu gồm **40 test đơn vị và 18 test tích hợp**, không có lỗi hoặc ca bị bỏ qua.

| Tiêu chí | Kết quả xác nhận |
| --- | --- |
| OTP hết hạn, gửi lại và sử dụng đồng thời | OTP hết hạn trả `410`, gửi lại trong cooldown trả `429`, mã cũ sau khi gửi lại trả `400`. Hai yêu cầu xác minh cùng mã nhận đúng một `200` và một `409`. |
| Reset password và thu hồi phiên | Token hết hạn và token đã dùng bị từ chối. Hai phiên có JWT riêng cùng truy cập được trước reset và cùng nhận `401` sau reset. Đăng nhập bằng mật khẩu mới cấp JWT dùng được. |
| Gửi thư sau commit | Hai ca tích hợp đi qua đăng ký và forgot-password xác nhận Auth chưa gọi mail sender khi transaction đang mở, không gọi khi rollback và gọi sau commit. Ba ca SMTP riêng kiểm tra Mailpit và hành vi giao thư khi transaction commit, rollback hoặc gửi lỗi. |
| HTTP và hộp thư QA | Backend nhận đăng ký thật qua HTTP và gửi OTP, OTP gửi lại và email reset vào Mailpit. Link reset dùng origin QA đã cấu hình. Response forgot-password không có `dev_reset_path`. Hai phiên HTTP độc lập cùng nhận `401` sau reset và phiên mới hoạt động. |
| Log backend | Đối chiếu hai OTP, token reset và ba JWT của lượt chạy HTTP với log container. Không tìm thấy các giá trị này trong log kiểm tra. |

Phiên được mô phỏng bằng hai lần đăng nhập HTTP cấp hai JWT khác nhau. Kiểm thử dùng backend, PostgreSQL và SMTP cục bộ. QA dùng chung và trình duyệt trên hai thiết bị vật lý chưa được kiểm thử.

Contract liên quan gồm `POST /api/v1/auth/register`, `/verify-email`, `/resend-otp`, `/forgot-password`, `/reset-password`, `/login` và `GET /api/v1/users/me`. Xem [Auth API contract](../Auth_API_Contract_v2.md).
