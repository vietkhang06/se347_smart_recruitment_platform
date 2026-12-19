# Phase 8 — prompt triển khai và nghiệm thu P8-01/02/03

Nguồn: sheet Phase 8, gid `846695349`, hàng "Phạm Ngọc Gia Khang". Phạm vi của owner là P8-01, P8-02, P8-03. Không đánh dấu đạt cho task của owner khác nếu chưa có bằng chứng riêng.

## Prompt triển khai

> Đọc toàn bộ hàng Phase 8 của Phạm Ngọc Gia Khang trong sheet nguồn và đối chiếu bản cập nhật mới nhất với repo, runbook, migration, API, script và Git diff. Giữ các thay đổi chưa commit. Lập ma trận cho P8-01/02/03 gồm yêu cầu, rủi ro, phụ thuộc, cách tái lập lỗi, thay đổi cần làm, phép thử và bằng chứng. Dùng project QA cô lập và ghi commit SHA của code đang chạy. Không chỉnh dữ liệu nguồn hay dọn volume.
>
> P8-01: kiểm kê `media_objects`, `media_assets`, CV và hai storage volume. Backup phải dừng khi thiếu file, sai size/hash, metadata sai quyền hoặc writer không trở lại healthy; tuyệt đối không xuất manifest PASS. Tạo test có khả năng bắt từng lỗi, sửa code, chạy lại test, cập nhật hướng dẫn tái lập.
>
> P8-02: trên bản sao DB và storage, kiểm Flyway migrate/validate, seed hai lần, so count/FK/hash của toàn bảng và object. Backup trước nâng cấp, restore vào project mới, kiểm DB/CV/ảnh trước boot; sau boot thử login, tải và ghi mới CV/ảnh. Diễn tập rollback bằng image/schema tương ứng và ghi rõ bước nào chưa chạy. Không coi `pg_restore` là nghiệm thu HTTP.
>
> P8-03: cố định một commit/dataset và checklist FE/BE/AI. Chạy luồng Candidate tìm/lưu/ứng tuyển; Recruiter đăng tin/nhận đơn/chuyển vòng; AI phân tích/ranking; restart và chạy lại smoke. Ghi từng case PASS/FAIL/BLOCKED/NOT_RUN cùng bằng chứng, lỗi còn mở, owner, người kiểm chéo và CI đúng SHA. Nếu fail, tạo vòng tái lập → sửa → test lại. Chỉ kết luận đạt khi có bằng chứng thực tế.

## Prompt kiểm thử local

### Prompt chạy giao diện thật bằng orca-cli

> Dùng `orca-cli` trên một tab cố định của frontend QA đã restore; lấy `browserPageId` từ `orca tab list --json` và truyền `--page <id>` cho mọi lệnh. Kiểm tra `orca status`, dùng `orca goto`, `orca snapshot --compact`, `orca click`, `orca fill`, rồi snapshot lại sau mỗi điều hướng vì element ref có thể thay đổi. Đọc mật khẩu từ env riêng và truyền bằng `--value-stdin`; không đưa secret vào argv, log, prompt hay Git. Ghi URL, tài khoản synthetic, thời điểm, kết quả UI và API/DB đối chiếu.
>
> Candidate: đăng nhập, tìm tin, lưu tin và kiểm tra badge/danh sách sau reload; bỏ lưu và xác nhận danh sách trống. Mở chi tiết tin, tải/chọn CV synthetic, chấp thuận xử lý dữ liệu, gửi hồ sơ, xác nhận trạng thái đã ứng tuyển và lịch sử/AI score. Recruiter: đăng nhập, xem ứng viên mới, AI ranking, chuyển giai đoạn qua hộp xác nhận; quay lại Candidate và kiểm tra trạng thái/lịch sử đã cập nhật. Sau restart backend, chạy lại smoke các luồng đọc và tải CV/ảnh. Với mỗi lỗi, ghi ca tái lập, sửa đúng lớp, chạy lại ca lỗi và hồi quy liên quan. Tổng hợp PASS/FAIL/BLOCKED theo task P8-01/02/03; không đánh dấu PASS toàn Phase 8 nếu còn gate FE/CI/rollback chưa đạt.

### Prompt nghiệm thu tập trung P8-01 và P8-02

> Chỉ dùng project Docker QA synthetic và thư mục backup mới ngoài Git. Ghi commit, Git diff, image digest, Flyway history, volume ID, thời điểm và cấu hình đã che secret. Trước mọi thao tác ghi, xác nhận tên project nguồn/đích và writer. P8-01: kiểm kê `media_objects`, `media_assets`, CV, hai volume; thực hiện backup format 2; so size và SHA-256 của từng file với metadata hoặc manifest, so owner/company, purpose, URL và trạng thái xóa. Lần lượt gây lỗi thiếu file, sai bytes/size và liên kết sai quyền trên bản sao; yêu cầu lệnh trả lỗi, không có manifest PASS và writer trở lại healthy; khôi phục fixture trong `finally` rồi chạy backup thành công.
>
> P8-02: lấy bản sao DB/CV ở V12 bằng tooling pin theo commit trong runbook. Verify dump/archive, fingerprint toàn bảng/schema/FK và CV trước boot. Restore vào project trống và boot image V12; thử login/download CV qua HTTP. Sau đó nâng cấp một bản sao lên migration hiện tại, `flyway validate`, seed hai lần và so count/FK/hash; backup format 2 DB/CV/media, restore vào project mới, so fingerprint/object trước boot. Boot bản restore, thử login, tải CV/ảnh cũ, upload và tải lại CV/ảnh mới qua HTTP. Cuối cùng diễn tập rollback bằng image V12 và backup V12 đồng bộ vào project mới, kiểm Flyway vẫn V12, fingerprint và CV hash bằng snapshot ban đầu, login/download CV sau restart. Mỗi bước có PASS/FAIL và bằng chứng; không suy diễn rollback từ `pg_restore` hoặc chỉ từ HTTP health.

> Dựng hoặc dùng project QA `matchajob-gk-test-*` cô lập trên Docker. Ghi `git rev-parse HEAD`, `git status --short`, cấu hình compose đã che secret, phiên bản Docker/Python, thời điểm chạy và dataset. Chạy unit/IT, seed hai lần, smoke HTTP, backend API, frontend qua trình duyệt, AI worker, backup/restore/fault injection. Dùng ảnh/CV synthetic. Kiểm response status, body, DB row, lịch sử, hash và UI khớp nhau. Với mỗi lỗi: lưu ca tái lập ngắn, sửa ở đúng layer, chạy lại ca lỗi và regression liên quan. Không công bố dump, env, token, CV thật hay log thô. Cuối cùng xuất bảng P8-01/02/03 gồm tiêu chí, kết quả, bằng chứng, giới hạn, SHA và việc còn lại.
