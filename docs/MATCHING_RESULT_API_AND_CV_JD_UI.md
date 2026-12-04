# SE347 — Matching API Integration + Result UI + Contract Test

Cập nhật 30/11/2026 cho P6-02 (Việt Khang), tại dòng 8 của sheet “Tasks tuần”. Phần triển khai thuộc MatchaJob SE347.

## Luồng đã triển khai

1. Recruiter tải danh sách hồ sơ qua `GET /api/v1/employer/applications`.
2. Mở chi tiết dùng Application ID thật; MatchingResultPanel gọi `GET /api/v1/applications/{applicationId}/match`.
3. `MatchingScheduler` tự nhận tác vụ chờ. `POST` cùng URL thực hiện enqueue idempotent theo khóa `app_match_<applicationId>` và trả `202 Accepted` với cùng cấu trúc `MatchingResultResponse` đầy đủ như `GET` (qua `MatchingService.getMatchResultStatus`). Khi job đã `COMPLETED`, lặp `POST` vẫn trả result đã lưu; khi đang `PENDING`/`PROCESSING`/`FAILED`, giữ nguyên job và `attemptCount` hiện tại. Backend dùng Worker `/api/v1/match/score` và lấy đầu vào từ hồ sơ đã lưu.
4. Backend lấy Job và CV snapshot bất biến từ DB. Worker request/response dùng snake_case; API cho FE dùng camelCase.
5. Transaction ngắn claim job dưới khóa application; HTTP Worker nằm ngoài transaction. Transaction khác lưu result + trạng thái job + application.match_score cùng lúc. Lease 120 giây, Worker timeout mặc định 60 giây (chạy nền qua scheduler), FE POST dùng timeout mặc định của HTTP client (15 giây) vì endpoint chỉ enqueue và trả 202.
6. GET đọc lại dữ liệu DB. Completed POST là idempotent: trả kết quả đã lưu, không tự chấm lại. Khi hết số lần thử (`FAILED`, `retryable=false`), lặp POST giữ nguyên `processingJobId` và `attemptCount`, không tạo job mới.

Giao diện tự đọc trạng thái mỗi 3 giây ở cả PENDING và PROCESSING, tối đa 40 lượt cho mỗi lần mở hoặc tải lại thủ công. GET chỉ đọc kết quả. Giao diện dừng tự cập nhật khi có kết quả cuối, khi tải lỗi hoặc khi đóng hồ sơ.

## Trạng thái và dữ liệu

| API status | UI | Score | POST |
|---|---|---|---|
| NOT_STARTED | Chưa chạy đối sánh | null | Có thể bắt đầu |
| PENDING | Đang chờ xử lý (queued) | null | Có thể chạy nếu retryable và đã qua retryAfter |
| PROCESSING | Đang xử lý | null | GET theo dõi; Backend kiểm tra yêu cầu trùng |
| COMPLETED | Hoàn tất | overallScore bắt buộc số nguyên 0..100; tiêu chí có thể null | Trả result cũ |
| FAILED | Xử lý thất bại | null | Dừng; không tự reset số lần thử |

`PENDING` là enum canonical tương ứng từ queued trong task. Không phát minh thêm QUEUED hoặc ERROR vào enum Backend. Lỗi tải HTTP/schema được giữ riêng ở FE.

Response bắt buộc có `applicationId`, `jobId`, `cvVersionId`, `status`, `overallScore`, `skillsScore`, `experienceScore`, `criteriaScores`, `matchedSkills`, `missingSkills`, `breakdown`, `explanation`, `processingJobId`, `evaluatedAt`, `message`, `retryable`, `retryAfter`, `attemptCount`, `maxAttempts`.

- Schema: `docs/contracts/schemas/matching-result.schema.json`.
- `breakdown` là object; danh sách skill là array string; không đổi null score thành 0.
- Score/boolean/string coercion từ Worker bị từ chối trước khi map Java DTO.
- Khi chưa COMPLETED: score/explanation/evaluatedAt null; breakdown/criteriaScores rỗng; skill arrays rỗng.
- COMPLETED không retry. Processing metadata của completed response có thể null vì endpoint trả result entity đã lưu.
- `evaluatedAt` được chốt độ chính xác microsecond để POST/GET không lệch do PostgreSQL làm tròn nanosecond.
- Không gửi raw CV, đường dẫn file nội bộ hoặc exception của Worker trong matching response.

## Lỗi và retry

| HTTP/code | Nghĩa | Hành động |
|---|---|---|
| 401 | Chưa đăng nhập/token không hợp lệ | Đăng nhập |
| 403 | Không sở hữu hồ sơ/Job | Kiểm tra quyền |
| 404 | Không có application/Job | Kiểm tra ID |
| 409 MATCHING_NOT_READY | Snapshot/raw CV chưa sẵn sàng | Đợi extraction, tải trạng thái rồi thử |
| 409 MATCHING_IN_PROGRESS | Đang có attempt sở hữu job | Chỉ GET |
| 409 MATCHING_BACKOFF | Chưa tới retryAfter | Đợi mốc thời gian |
| 409 MATCHING_RETRY_EXHAUSTED | Job FAILED/hết lần thử | Kiểm tra dịch vụ; không tự xóa/reset job |
| 409 MATCHING_STATE_CONFLICT / MATCHING_LEASE_LOST | Trạng thái không nhất quán/lease đổi | Tải lại, kiểm tra log |
| 502 MATCHING_WORKER_UNAVAILABLE | Worker mất kết nối/HTTP lỗi | GET lại trạng thái; retry theo metadata |
| 502 MATCHING_WORKER_REJECTED | Worker trả lỗi 4xx không tạm thời | Sửa request/integration; không retry tự động |
| 502 MATCHING_WORKER_SCHEMA_ERROR | Worker trả JSON không đúng contract | Sửa mismatch; không lưu điểm giả |

Connection error, HTTP 429 hoặc 5xx của Worker là lỗi có thể thử lại. Sau attempt 1 backoff 4s; attempt 2 backoff 8s; attempt 3 dừng FAILED. Worker 4xx khác hoặc sai schema là lỗi dừng. Metadata DB mới là nguồn quyết định có thử tiếp hay không.

Nếu trình duyệt timeout hoặc hủy POST, Backend có thể vẫn xử lý. Giao diện đọc lại trạng thái trước khi cho POST tiếp. Khi gặp 401, 403 hoặc 404, màn hình bỏ kết quả đang giữ và hiện thông báo tương ứng. Đóng modal hoặc đổi hồ sơ sẽ hủy request và bỏ phản hồi cũ.

## Cấu hình

Local frontend: trong `frontend/.env.local` đặt `VITE_DATA_SOURCE=api` và `VITE_API_BASE_URL=http://localhost:8081/api` (đổi cổng nếu chạy Backend trực tiếp 8080). Khởi động lại Vite sau khi đổi env.

Compose truyền VITE_DATA_SOURCE mặc định api. Không bật `ai-stub` profile khi nghiệm thu. `VITE_MATCHING_FIXTURE_FALLBACK` không còn được sử dụng. Matching fixtures chỉ phục vụ test, không được import trong runtime API adapter.

Worker provider/scoring algorithm được giữ nguyên. Source hiện vẫn dùng DeterministicTestProvider cho matching, kể cả lớp OpenAIProvider; không khẳng định đã gọi API LLM bên ngoài. Việc thay scoring provider cần phối hợp owner AI, ngoài phạm vi adapter/UI/contract.

## Kiểm thử

Đọc hướng dẫn từng lệnh trong `docs/MATCHING_TASK_COPY_GUIDE_VI.md`. Script live tạo tài khoản và tài nguyên test thật qua HTTP, dùng CV DOCX tự sinh, không chèn điểm bằng SQL, không dùng stub server. Kết quả được in theo test case và ghi summary.json; lỗi làm exit code khác 0; ca chưa chạy được ghi NOT_RUN và kết quả PARTIAL.

Phân biệt: unit/component test cô lập; contract kiểm tra schema/Java serialization/FE validator; live acceptance kiểm tra HTTP qua DB và Worker. Chạy unit không được suy ra live PASS.


## Đối chiếu kết quả trên trình duyệt

1. Chạy Backend, PostgreSQL, Worker và Frontend ở chế độ API. Để `MATCHAJOB_MATCHING_PROCESSING_ENABLED=true` cho luồng tự chấm. Dùng môi trường test có tài khoản ứng viên và nhà tuyển dụng thuộc công ty đăng tin.
2. Tạo JD với ít nhất một kỹ năng trùng và một kỹ năng không có trong CV test. Tải DOCX/PDF, chọn đúng bản CV và nộp đơn. Dùng CV được phép đưa vào minh chứng của nhóm.
3. Đăng nhập nhà tuyển dụng, mở **Ứng viên → Hồ sơ → Mức độ phù hợp CV với tin tuyển dụng**. Trong DevTools, lưu response JSON của GET `/api/v1/applications/{applicationId}/match`.
4. Đối chiếu điểm tổng với `overallScore`, thanh tiêu chí với `criteriaScores` (điểm kỹ năng/kinh nghiệm từ field tương ứng nếu thiếu khóa), danh sách kỹ năng với `matchedSkills` và `missingSkills`, giải thích với `explanation`. Khi chưa hoàn tất, điểm hiển thị dạng gạch ngang. Điểm 0 do API trả về vẫn hiển thị là 0/100.
5. Ghi SHA nhánh nộp, Application ID, số ca đạt/trượt, thời gian từ bấm **Hồ sơ** đến khi kết quả hiển thị và ảnh chụp. Các lượt đo đơn lẻ chỉ phản ánh phiên kiểm thử. Khi chia sẻ ảnh hoặc JSON, giữ riêng token và thông tin CV cá nhân.
