# P8-15 — Quyền gắn và xóa ảnh

Kiểm thử trên working tree dựa trên commit `b62c04bb238d`. PostgreSQL 16 và dữ liệu tổng hợp chạy trong môi trường QA cục bộ. Kiểm thử tích hợp dùng Spring MVC và transaction PostgreSQL thực. Lượt HTTP dùng backend đóng gói riêng tại `127.0.0.1:48851`.

Maven `verify` mục tiêu qua **43 test đơn vị và 39 test tích hợp**, gồm hồi quy OTP, reset và Google với nhà cung cấp mô phỏng. Hai suite frontend về contract và giao diện avatar qua **10 test**. QA dùng chung chưa được kiểm thử.

## Contract Profile–Company–Media

| API | Hành vi |
| --- | --- |
| `POST /api/v1/media/upload` | Trả ID và URL của ảnh theo `media_type`. Logo và cover bắt buộc thuộc công ty mà Employer quản lý. |
| `POST /api/v1/media?purpose=...` | Trả URL `/api/v1/media/{id}/content` cho luồng upload theo purpose. Khi gắn qua trường URL, backend kiểm tra quyền sở hữu và purpose trước khi lưu. |
| `PATCH /api/v1/users/me` | `avatar_media_id` hoặc `avatar_url` gắn ảnh hợp lệ. Gửi `null` để clear, bỏ qua trường để giữ giá trị hiện tại. |
| `PATCH /api/v1/companies/{id}` | Employer có quyền trên công ty mới được gắn `logo_media_id` hoặc `cover_media_id`. URL media được kiểm tra theo cùng purpose. Gửi `null` để clear. |
| `DELETE /api/v1/media/{id}` | Chủ ảnh nhận `204` khi ảnh không còn tham chiếu, kể cả khi ảnh đã được hệ thống tombstone sau clear hoặc replace. Ảnh đang tham chiếu trả `409`. Xóa ảnh đang hoạt động của chủ khác trả `403`. ID không tồn tại trả `404`. |

Khi gắn theo ID hoặc URL nội bộ, transaction khóa các hàng media theo thứ tự cố định. Sau khi lưu tham chiếu mới hoặc clear thành công, backend đánh dấu tombstone cho ảnh cũ nếu ảnh thuộc phạm vi tài khoản hoặc công ty và đã hết tham chiếu. URL ảnh cũ trả `404` ngay sau commit. Nếu bind mới lỗi, transaction giữ ảnh cũ. GC offline xử lý cả media assets tombstone đủ 24 giờ sau khi kiểm tra tham chiếu và tạo backup.

## Ma trận quyền và kết quả

| Trường hợp | Avatar | Logo và cover |
| --- | --- | --- |
| Đúng chủ, đúng purpose, ảnh còn đọc được | `200` cho Candidate hoặc Employer | `200` cho Employer có quyền quản lý công ty |
| Sai chủ hoặc ngoài phạm vi | `403` khi dùng ảnh của tài khoản khác | `403` với ảnh ID của công ty khác hoặc URL của tài khoản khác. Thành viên Employer được gắn ảnh ID thuộc công ty mình quản lý. Candidate không có quyền sửa công ty hoặc upload logo/cover. |
| Sai purpose | `400` | `400` |
| Đã tombstone hoặc ID không tồn tại | `404` | `404` |
| Có metadata nhưng file bị mất | `404` khi gắn theo ID | `404` khi gắn theo ID |
| Replace thất bại | GET vẫn trả ảnh cũ và byte ảnh khớp | PATCH logo hợp lệ cùng cover sai purpose rollback cả hai trường. GET vẫn trả cả hai ảnh cũ và byte ảnh khớp. |
| Clear rồi delete | Delete đang gắn `409`. Clear xong, GET ảnh cũ trả `404` trước khi gọi DELETE. Chủ ảnh gọi DELETE lại vẫn nhận `204`. | Cùng hành vi cho logo và cover |

### Bind/delete đồng thời

`MediaBindingLifecycleIT` kiểm tra cả hai thứ tự trên avatar, logo và cover, cho cả đường ID lẫn URL.

- Bind giữ khóa trước thì bind trả `200`, delete trả `409`. Tham chiếu và nội dung ảnh còn đọc được.
- Delete giữ khóa trước thì delete trả `204`, bind trả `404`. Hồ sơ hoặc công ty không lưu tham chiếu tới ảnh đã xóa.

Lượt HTTP thực qua cả hai endpoint upload đều đạt. Kết quả cạnh tranh thực tế ghi theo thứ tự **bind / delete**.

| Ảnh | Gắn bằng ID | Gắn bằng URL |
| --- | --- | --- |
| Avatar | `404 / 204` | `200 / 409` |
| Logo | `404 / 204` | `404 / 204` |
| Cover | `404 / 204` | `404 / 204` |

Mỗi lượt HTTP đều đọc lại tham chiếu để đối chiếu trạng thái sau race. Trước đó, từng luồng đã kiểm tra replace bằng ảnh tombstone, đối chiếu ảnh cũ theo từng byte, rồi chạy clear và delete.

## Xác minh sau review Zelrious

Kiểm thử trên nhánh PR #84 dựa trên `740a34e`, với PostgreSQL 16 cô lập. Không có thay đổi migration.

| Nhận xét | Kết quả |
| --- | --- |
| URL ảnh cũ sau replace hoặc clear | Sáu luồng HTTP trên avatar, logo và cover theo ID và URL xác nhận ảnh cũ trả `404` ngay sau replace hoặc clear thành công. Khi replace lỗi, GET còn trả đúng byte ảnh cũ. Ảnh dùng chung vẫn đọc được đến khi tham chiếu cuối cùng bị clear. Thành viên cùng công ty có quyền thay ảnh của công ty theo chính sách hiện có. |
| Gửi lại URL không đổi | Thành viên gửi lại URL logo do người khác tải kèm địa chỉ mới. API lưu được địa chỉ và giữ nguyên ảnh, không kiểm quyền bind lại. |
| URL ngoài có ký tự đặc biệt | Avatar, logo và cover giữ được URL CDN chứa khoảng trắng và ký tự `|`. URL media nội bộ vẫn qua kiểm tra ownership và purpose. |
| Dọn ảnh đã tombstone | 25 test ops đạt. Truy vấn GC chạy trên PostgreSQL QA chọn ảnh tombstone đủ 24 giờ không còn tham chiếu và loại ảnh còn tham chiếu. Lượt PostgreSQL dùng transaction rollback. Chế độ apply được kiểm tra bằng test mô phỏng, không dọn dữ liệu QA. |

Maven `verify` mục tiêu đạt **43 test đơn vị và 24 test tích hợp**, không có lỗi hoặc ca bị bỏ qua. Sáu luồng HTTP qua backend riêng tại `127.0.0.1:48856` đều đạt, gồm race bind/delete. QA dùng chung chưa được kiểm thử.
