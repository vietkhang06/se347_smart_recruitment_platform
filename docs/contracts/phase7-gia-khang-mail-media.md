# P7-10/P7-17 — giao nhận mail và media

Nguồn phân công: workbook Nhóm 7 bản (3), Tasks tuần 07–13/12/2026. Phần này là contract do Gia Khang đề xuất/triển khai, chưa có xác nhận tích hợp của owner khác.

## Mail delivery

Gia Khang cung cấp `AccountMailService` và Mailpit QA. Phúc Khang sở hữu token/OTP/account/verify/reset/rate limit. Trong transaction thật tạo token đã hash, publish `sendAfterCommit(new AccountMail(Purpose.EMAIL_VERIFICATION hoặc PASSWORD_RESET, recipient, rawValue, ttlMinutes))`. Gọi ngoài transaction bị từ chối trước publish; listener chỉ chạy AFTER_COMMIT, không fallback; rollback không gửi. `send(request)` chỉ dùng ngoài transaction và trả SMTP_ACCEPTED/message ID/attempts hoặc exception đã redacted. SMTP_ACCEPTED là server nhận thư; inbox được kiểm riêng. Khi bật mail, sender/SMTP host phải được cấu hình rõ; sender address được validate lúc khởi tạo.

Mail gửi plain text UTF-8, link theo FE base URL cấu hình, không nhận redirect URL từ browser. QA dùng Mailpit riêng, không relay thư ra ngoài. Secret/OTP/token/body không ghi log. Connection/read/write timeout mỗi thao tác SMTP là 3 giây, retry tối đa 3 lần chỉ cho lỗi connection/socket; nghỉ 100/200 ms giữa lần thử. Authentication/parse/preparation, recipient rejection và lỗi không xác định không tự retry. Không retry hàng loạt khi có lỗi recipient/partial delivery để tránh gửi trùng; owner quyết định resend.

`sendAfterCommit` chỉ publish event, không trả receipt gửi thư. Listener đồng bộ tự bắt RuntimeException delivery và chỉ log loại lỗi, không để lỗi delivery thoát qua commit của account đã lưu. Không dựa vào cách Spring xử lý exception để bảo đảm hợp đồng này. Publish thành công không phải SMTP_ACCEPTED, cũng không có trạng thái delivery bền vững/outbox qua restart. Listener vẫn chiếm thread request trong lúc chờ SMTP/retry; timeout từng socket không phải deadline tổng của request. Nếu Auth cần nhận lỗi/receipt trực tiếp, hoàn tất transaction token trước rồi gọi `send` ngoài transaction; nếu cần response không bị chờ hoặc delivery bền vững, phải chốt async/outbox cùng owner, chưa triển khai trong adapter này. Owner thiết kế resend và generic response, không suy ra HTTP thành công là đã có thư trong inbox.

## Media API triển khai

Context `/api`; response camelCase. `POST /v1/media?purpose=avatar|company_logo|company_cover`, multipart field `file`, bearer Candidate/Employer: 201 `{id,ownerId,purpose,mimeType,sizeBytes,sha256,width,height,createdAt,url}`. Không nhận owner ID từ client. Company logo/cover chỉ Employer. `GET /v1/media/{id}` metadata chỉ owner. `GET /v1/media/{id}/content` public cho ảnh đã kiểm bytes; URL canonical trả về `/api/v1/media/{id}/content`. CV không nằm trong endpoint này. `DELETE /v1/media/{id}` chỉ owner: 204 tombstone; 409 nếu ảnh còn được hồ sơ/company tham chiếu. 400 sai purpose/name/type/bytes/dimensions, 413 vượt media limit, 401/403/404 theo quyền/tồn tại.

Giới hạn mặc định 5 MiB, mỗi cạnh <=8192, tổng <=4 triệu pixel; JPG/PNG/WebP phải decode thật, MIME/extension/bytes cùng loại. Tên phải có phần tên và extension, không nhận `png`/`.png`. Lỗi decoder IOException/RuntimeException trả 400 đã redacted; account không còn tồn tại/soft-delete trả 403. Key do server tạo; filesystem riêng `/data/media`, volume `media_storage`. Response không có đường dẫn filesystem. Header content type cố định, nosniff, CSP sandbox, no-store. SVG/HTML/GIF và path traversal bị từ chối. Giới hạn 4 MP giảm cấp phát từng ảnh, không phải bảo đảm chống OOM dưới concurrency không giới hạn; tăng `MATCHAJOB_MEDIA_MAX_PIXELS` cần đánh giá lại heap/load. Error media trả ProblemDetail có type, timestamp và code `MEDIA_<HTTP_STATUS_NAME>`.

## Binding và lifecycle cần Phúc Khang/FE xác nhận

Gia Khang chưa sửa Profile/Company hoặc FE. Phúc Khang phải kiểm media owner/purpose/deleted state và lock `media_objects` row trong transaction bind (dùng `MediaService.find(id,true)` trong transaction), rồi lưu URL canonical. Clear/replace chỉ đổi reference sau khi upload mới thành công; lỗi bind giữ ảnh cũ. FE chỉ thông báo saved sau bind và GET/readback.

Delete tombstone chưa xóa bytes ngay. `python scripts/phase7_ops.py gc_media --project-name ... --env-file ...` là dry-run upload chưa bind/deleted >=24h. `--apply` bắt backend writer đã dừng, tạo backup nhất quán trước rồi dọn metadata/bytes không có reference; log recovery backup. Không chạy GC đồng thời bind. Binding an toàn dưới concurrency còn phụ thuộc Phúc Khang tuân transaction/row-lock này.

### Contract binding bắt buộc (owner Phúc Khang)

Mapping duy nhất: `avatar → users.avatar_url`, `company_logo → companies.logo_url`, `company_cover → companies.cover_image_url`. Trong cùng transaction với cập nhật reference, gọi `MediaService.find(id, true)` (SELECT FOR UPDATE chỉ có ý nghĩa trong transaction), lấy dữ liệu DB để kiểm tồn tại/chưa deleted, owner hoặc quyền sử dụng theo nghiệp vụ, purpose và role. Không tin owner/purpose/URL do client khai báo. CompanyService hiện nhận logoUrl/coverImageUrl tại update/create; các điểm này chưa thực thi binding contract. CandidateProfileService/User profile cũng cần owner nối trường avatar, không phải triển khai lại profile trong PR media.

Company RBAC/membership hiện hữu quyết định quyền sửa company và quyền dùng media của thành viên; không suy ra mọi employer đều dùng được mọi ảnh, cũng không tự áp chính sách single-owner thay membership. Candidate không upload company media. Lỗi validate phải rollback toàn transaction và giữ reference cũ. Chuỗi replace: upload mới → lock/validate/bind mới → commit → mới xét tombstone ảnh cũ. Clear chỉ thay reference, không xóa physical bytes. Delete cùng row-lock phải kiểm reference; GC chỉ offline, không cạnh tranh với writer.

### Canonical URL và FE (owner Thông/Bảo Khanh)

Canonical `/api/v1/media/{id}/content` là đường dẫn backend, không phải FE. Ví dụ FE origin :5173 và API base :8081/api, ảnh phải dùng backend origin :8081. Không dùng trực tiếp relative URL vào img hoặc `new URL(url, window.location.origin)`.

Helper đang có: `frontend/src/services/httpClient.js::buildFullUrl` đọc VITE_API_BASE_URL và tránh `/api/api/`; có thể tái sử dụng phần resolve thuần URL hoặc wrapper theo contract này, không gọi authenticated HTTP GET cho ảnh public. Khi public API base có prefix deploy (ví dụ https://api.example.test/gateway/api), canonical phải được ánh xạ theo API base đó thành /gateway/api/v1/media/..., không làm mất prefix hoặc ghép /api/api/. Backend host/port lấy từ cấu hình, không hardcode localhost:8081. Absolute HTTP(S) image URL chỉ giữ nếu policy hiện hữu cho phép; không tự mở thêm scheme, URL fetch phía BE hoặc quyền storage. CV không đi qua image helper; vẫn dùng flow download có auth.

Các caller cần FE owner nối: `Header.jsx` hiện chỉ render avatar URL dạng absolute HTTP(S)/data:image; relative canonical chưa được hỗ trợ. `authService.js` map avatar_url sang avatarUrl nhưng chưa resolve origin. Company logo/cover consumers phải dùng cùng helper. Không thay global external-image/data URL policy trong PR này.

### Ma trận giao nhận — chưa phải kết quả E2E

| Case | Expected | Trạng thái cross-module |
|---|---|---|
| Owner bind đúng media | Commit reference đúng canonical | NOT_RUN — chờ binding |
| Media người khác | Reject theo ownership/membership policy | NOT_RUN |
| Sai purpose | Reject, reference cũ giữ nguyên | NOT_RUN |
| Tombstone | Reject | NOT_RUN |
| Media không tồn tại | Reject | NOT_RUN |
| Replace/bind lỗi | Rollback, giữ ảnh cũ | NOT_RUN |
| Delete đang referenced | 409 | Adapter/reference guard có test DB fixture; E2E binding NOT_RUN |
| Clear rồi delete | 204 tombstone, bytes giữ tới GC | Adapter có test; E2E profile/company NOT_RUN |
| Bind/delete đồng thời | Cùng lock, không dangling reference | NOT_RUN — phải kiểm sau triển khai binding |
| FE khác origin | URL trỏ backend cấu hình, không /api/api/ | NOT_RUN |
| Đổi backend port/prefix deploy | Ảnh vẫn đọc đúng origin/prefix | NOT_RUN |
| CV | Auth/ownership còn bắt buộc | Adapter/CV regression có bằng chứng; flow tích hợp mới NOT_RUN |

Phân biệt: media adapter đã triển khai; binding/URL contract đã chuẩn hóa; cross-module integration chờ owner; chưa ký end-to-end acceptance.

## Môi trường ngoài cần chốt

Phúc Khang cung cấp Google origins/redirect và Auth payload. HGK cung cấp gateway sandbox/callback path/signature requirements. Gia Khang cấu hình env sau khi nhận; không tự thiết kế provider của hai module đó. Callback public/HTTPS và email Internet chưa được cấu hình/nghiệm thu từ Mailpit local.

Tham chiếu: [Spring Boot 3.3 email](https://docs.spring.io/spring-boot/3.3/reference/io/email.html), [Mailpit Docker](https://mailpit.axllent.org/docs/install/docker/), [TwelveMonkeys ImageIO](https://github.com/haraldk/TwelveMonkeys).
