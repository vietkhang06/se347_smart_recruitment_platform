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
| `DELETE /api/v1/media/{id}` | Chủ ảnh nhận `204` khi ảnh đã được tháo tham chiếu. Ảnh còn tham chiếu trả `409`, sai chủ trả `403`, ID không tồn tại hoặc đã tombstone trả `404`. |

Khi gắn theo ID hoặc URL nội bộ, transaction khóa hàng media để tuần tự hóa với delete. Clear và replace chỉ cập nhật tham chiếu. Client có thể gọi DELETE cho ảnh cũ sau khi cập nhật thành công. DELETE đánh dấu tombstone và giữ bytes cho quy trình dọn dẹp hiện có.

## Ma trận quyền và kết quả

| Trường hợp | Avatar | Logo và cover |
| --- | --- | --- |
| Đúng chủ, đúng purpose, ảnh còn đọc được | `200` cho Candidate hoặc Employer | `200` cho Employer có quyền quản lý công ty |
| Sai chủ hoặc ngoài phạm vi | `403` khi dùng ảnh của tài khoản khác | `403` với ảnh ID của công ty khác hoặc URL của tài khoản khác. Thành viên Employer được gắn ảnh ID thuộc công ty mình quản lý. Candidate không có quyền sửa công ty hoặc upload logo/cover. |
| Sai purpose | `400` | `400` |
| Đã tombstone hoặc ID không tồn tại | `404` | `404` |
| Có metadata nhưng file bị mất | `404` khi gắn theo ID | `404` khi gắn theo ID |
| Replace thất bại | GET vẫn trả ảnh cũ và byte ảnh khớp | PATCH logo hợp lệ cùng cover sai purpose rollback cả hai trường. GET vẫn trả cả hai ảnh cũ và byte ảnh khớp. |
| Clear rồi delete | Delete đang gắn `409`, sau clear `204`, đọc ảnh `404` | Cùng hành vi cho logo và cover |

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
