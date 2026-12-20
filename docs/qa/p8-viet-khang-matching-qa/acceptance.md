# Bằng chứng nghiệm thu Matching P8

## Phạm vi và nguồn đối chiếu

- Nhánh: `feat/p8-viet-khang-matching-qa`
- Base: `origin/main` tại `8b8db96c4b98bcdd0b080306cd047f6b1402349b`.
- P7 Matching PR #65 đã merge; phần triển khai P7 có trong base này.
- Hợp đồng phản hồi Matching được đối chiếu tại `backend/src/main/java/com/matchajob/matching/dto/MatchingResultResponse.java` và `backend/src/main/java/com/matchajob/matching/service/MatchingResultMapper.java`.
- Hợp đồng Ranking được đối chiếu tại `backend/src/main/java/com/matchajob/application/dto/ApplicationRankingItem.java`.
- Công cụ đọc web không mở được Google Sheet được giao. Tiêu chí nghiệm thu dưới đây dựa trên nội dung P8 bạn đã cung cấp và mã nguồn repository.

## Truy vết yêu cầu và kết quả

| Task | Bằng chứng | Kết quả |
|---|---|---|
| P8-04 polling và retry | `matching-result.test.jsx`: polling PENDING → PROCESSING → COMPLETED, chu kỳ đúng 3 giây, dừng sau 40 lần, retry-after, tải lại trạng thái sau POST lỗi, huỷ khi đổi application, bỏ qua phản hồi cũ và dọn request khi đóng panel. | PASS (tự động) |
| P8-05 contract và trạng thái điểm | DTO Backend khai báo status, điểm tổng/thành phần/criteria, kỹ năng đạt/thiếu, breakdown, explanation, CV version, trường retry và timestamp. Contract tests kiểm tra hình dạng JSON; UI tests xác nhận 0 là điểm hợp lệ, null là chưa chấm, trạng thái pending/failed không tự tạo điểm và breakdown/explanation/provenance hiển thị theo phản hồi. | PASS (fixture contract tự động) |
| P8-05 accessibility | Badge provenance trong Ranking không còn ép cỡ chữ 10px; dùng typography Bootstrap `small`/badge hiện có (12px khi cỡ chữ gốc của ứng dụng là 16px). Tương phản tính từ các cặp màu Bootstrap: chữ tối trên warning `#ffc107` = 9.46:1; chữ tối trên info `#0dcaf0` = 7.88:1; chữ trắng trên secondary `#6c757d` = 4.69:1. Cả ba đều vượt ngưỡng WCAG AA 4.5:1 cho chữ thường. | PASS (đối chiếu CSS và màu) |
| P8-06 thứ tự Ranking và identity | `ranking-p8-order.test.jsx`: phản hồi synthetic có điểm hoà, chưa chấm và nhiều application cùng candidate; mapper và thao tác mở hồ sơ giữ thứ tự Backend cùng application ID. `candidate-detail-p8-identity.test.jsx`: hai application synthetic trả về và tải hai CV version riêng. Ranking tests hiện có kiểm tra refresh, đổi job/tab, huỷ request cũ và trạng thái chưa chấm. | PASS (test synthetic tự động) |
| Tích hợp Backend thật | Docker không kết nối được `dockerDesktopLinuxEngine`; không có container Backend/Worker/database khả dụng. Không thu được phản hồi API live. | BLOCKED |
| Browser acceptance tại 1440px và 390px | Frontend mock chạy local nhưng `/employer` chuyển hướng tới trang đăng nhập nhà tuyển dụng. Không có tài khoản demo phù hợp; chưa chụp Ranking/Matching ở hai viewport và chưa đo computed style trên browser. | BLOCKED |
| So sánh JSON API live với UI / thứ tự Ranking Backend | Tests bao phủ mapping contract bằng fixture và thứ tự bằng dữ liệu synthetic. Đối chiếu Backend thật với browser cần Backend khả dụng và session nhà tuyển dụng. | BLOCKED (live) |

Fixture synthetic không dùng dữ liệu CV thật hoặc dữ liệu cá nhân.

## Lệnh đã chạy

| Lệnh | Kết quả |
|---|---|
| `npm test -- src/tests/matching-result.test.jsx` | PASS — 1 file, 20 tests |
| `npm test -- src/tests/ranking.test.jsx` | PASS — 1 file, 26 tests |
| `npm test -- src/tests/ranking-p8-order.test.jsx src/tests/candidate-detail-p8-identity.test.jsx` | PASS — 2 files, 3 tests |
| `npm test` | PASS — 49 files, 346 tests |
| `npm run lint` | PASS — exit 0; còn cảnh báo trên toàn repository, gồm cảnh báo React effect đã có |
| `npm run build` | PASS — Vite xử lý 500 modules và tạo production assets |
| `git diff --check` / kiểm tra staged diff | PASS trước từng commit; kiểm tra cuối được ghi trong audit commit |
| `docker ps --format ...` | BLOCKED — không truy cập được pipe Docker Desktop Linux engine |

## Giới hạn nghiệm thu đã xác định

Bằng chứng tự động trên Frontend xác minh ngữ nghĩa điểm, API contract, vòng đời polling, thứ tự Ranking synthetic và CV gắn theo application. Tích hợp Backend thật và browser acceptance 1440px/390px còn mở đến khi dịch vụ matching và session test nhà tuyển dụng khả dụng.
