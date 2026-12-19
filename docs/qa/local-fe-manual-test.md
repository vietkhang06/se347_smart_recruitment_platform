# Kịch bản kiểm thử MatchaJob trên FE local

Chạy frontend từ thư mục chính với `VITE_DATA_SOURCE=api` và `VITE_API_BASE_URL=http://localhost:8081/api`. Dùng tài khoản Candidate và Recruiter của bộ seed QA cùng mật khẩu trong env riêng. Dùng CV PDF synthetic và tạo tin có tiêu đề riêng cho mỗi lượt chạy.

| Bước | Thao tác trên FE | Kết quả mong đợi |
| --- | --- | --- |
| 1 | Recruiter đăng nhập, tạo và đăng tin QA | Tin xuất hiện trong danh sách quản lý và ở trang Việc làm |
| 2 | Candidate đăng nhập, tìm tin theo tiêu đề, mở chi tiết | Tên công ty và tin tuyển dụng khớp dữ liệu đã tạo |
| 3 | Bấm lưu, tải lại trang, mở danh sách đã lưu rồi bỏ lưu | Tin vẫn có sau tải lại. Sau bỏ lưu, tin biến mất và badge giảm một |
| 4 | Tải CV synthetic lên, mở tin, chọn CV và gửi hồ sơ | Ứng tuyển thành công. Trang hồ sơ ứng tuyển có đúng một đơn cho tin QA |
| 5 | Recruiter mở Kho ứng viên và bảng xếp hạng AI, tìm đơn vừa gửi | Đúng ứng viên và tin. Ghi điểm hoặc trạng thái xử lý thực tế cùng nhãn fallback nếu có |
| 6 | Trong Quy trình, chuyển ứng viên từ Mới sang Sàng lọc, tải lại | Hồ sơ vẫn nằm ở cột Sàng lọc |
| 7 | Candidate đăng nhập lại, mở Chi tiết & lịch sử | Đơn hiển thị Sàng lọc và có sự kiện chuyển vòng |
| 8 | Candidate mở Hồ sơ & CV, tải CV. Mở hồ sơ có avatar QA | PDF mở được, ảnh hiển thị. Đối chiếu SHA-256 với tệp ban đầu nếu đang nghiệm thu restore |

Với Orca, tạo tab bằng `orca tab create --url http://localhost:5173/`, lấy `browserPageId` từ `orca tab list --json`, rồi dùng `orca snapshot --page <id> --compact`, `orca click --page <id> --element @eN`, và `orca fill --page <id> --element @eN --value-stdin` cho mật khẩu. Lấy snapshot mới sau khi đổi trang. Ghi PASS/FAIL cho từng hàng, URL và lỗi quan sát được để tái lập.
