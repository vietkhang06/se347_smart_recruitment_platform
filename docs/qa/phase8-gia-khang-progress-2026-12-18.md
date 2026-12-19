# Phase 8 — tiến độ P8-01/02/03 (18/12/2026)

> Cập nhật 19/12: P8-01 và P8-02 đã có diễn tập bổ sung, gồm rollback V12; xem [báo cáo nghiệm thu P8-01/02](phase8-p8-01-02-acceptance-2026-12-19.md). Bảng bên dưới là trạng thái lịch sử ngày 18/12.

Nguồn yêu cầu: Google Sheet gid `846695349`, hàng Phạm Ngọc Gia Khang. Baseline Git `8b8db96c4b98bcdd0b080306cd047f6b1402349b` với thay đổi local chưa commit; đây **không** phải CI gate theo một commit đã chốt. Môi trường: Windows 11, Docker 29.7.2, Compose 5.5.0, Python 3.11.9; QA source `matchajob-gk-test-16`, restore riêng `matchajob-gk-restore-20261208-recovery-run`. Artifact backup, env và kết quả có thông tin riêng tư nằm ngoài Git trong `%TEMP%/matchajob-p8-qa-20261218/`.

| Task | Trạng thái | Bằng chứng và giới hạn |
| --- | --- | --- |
| P8-01 | Đã sửa, cần kiểm chéo | Backup kiểm `media_objects`, `media_assets`, size/hash của object và liên kết ảnh đúng owner/company, purpose, URL, deleted_at. 23/23 unit test PASS. QA fault injection: thiếu file và sai bytes đều bị từ chối, không có manifest PASS, backend trở lại healthy. `media_assets` V14 không có hash gốc nên thay bytes cùng size trước lần backup đầu tiên chưa thể phát hiện; từ backup trở đi manifest khóa SHA-256. |
| P8-02 | Phần lớn đã chạy, chưa đóng | Seed hai lần giữ count users 10, companies 4, jobs 15, CV 4, media_objects 1; count/hash của 39/40 bảng giữ nguyên, chỉ `users` đổi do `last_login_at`. 27/27 recovery checks PASS: toàn bảng/schema/object bằng nhau trước boot; restore vào project mới, login, tải CV/ảnh đúng hash và ghi mới được; archive sửa hoặc thiếu checksum bị chặn trước khi tạo tài nguyên. `MediaMigrationIT` PASS trên DB QA copy: Flyway V12→V13→V15, validate, bảo toàn dòng và checksum V1–V12. Diễn tập rollback V12 với image/storage tương ứng còn chưa chạy. |
| P8-03 | Chưa đạt gate chung | 61/61 live owner checks PASS; Candidate/Recruiter API local tạo tin→tìm→upload CV→ứng tuyển→chặn trùng→chuyển vòng→lịch sử PASS. Saved Jobs lỗi 500 đã sửa và retest: GET count/IDs/list 200, lưu lặp một dòng, tách tài khoản và bỏ lưu PASS. Backend unit 539/539 PASS; AI worker 169/169 test PASS khi cung cấp fixture contract. Orca CLI browser trên restore FE: Candidate đăng nhập, lưu/bỏ lưu việc và kiểm tra sau reload, ứng tuyển bằng CV synthetic, xem AI score 60/100 và lịch sử; Recruiter thấy đơn mới, ranking 60%, chuyển Kanban Mới → Sàng lọc; Candidate đăng nhập lại và thấy trạng thái Sàng lọc. FE lint 0 error, 76 warning; FE unit lần đầu 323 PASS/18 FAIL, lần hai 322 PASS/19 FAIL. CI cùng một SHA, kiểm chéo độc lập và đầy đủ các gate FE chưa có. |

## Lỗi mở và phụ thuộc

1. P8-19 Saved Jobs: `/count` và `/ids` từng trả 500 do SQL `ANDj`; đã sửa và retest HTTP 200, save trùng/account isolation/remove PASS. Owner chính: Đại Hưng cần tích hợp patch; tim/list/count đã retest PASS trên Orca browser của restore QA.
2. FE test: 18/341 fail lần đầu; 19/341 fail lần hai trên 16 file. Các nhóm fail gồm auth 401/403, đăng ký Candidate/Employer, Google OAuth, reset password, saved-job heart, search filter, Recruiter KPI/company và billing. Có case auth 401/403 thiếu banner. Owner FE liên quan cần tái lập từng case và sửa trước gate chung. 76 lint warning chưa chặn build nhưng cần được theo dõi. JSON chi tiết nằm trong artifact QA riêng ngoài Git.
3. Host port 5173 trả về WorkBrain dù Docker báo frontend QA publish cùng port. Browser QA dùng cổng restore 48574 để tránh nhầm ứng dụng. Cần cấu hình cổng QA riêng khi tái lập.
4. P8-03 cần PR của các owner được chốt về cùng commit, CI đúng SHA, người kiểm chéo. Trạng thái hiện tại không đủ điều kiện đánh dấu PASS.

## Lệnh tái lập chính

```powershell
python scripts/test-phase7-ops.py
python scripts/test-p8-saved-jobs-live.py --project-name matchajob-gk-test-16 --env-file C:/path/to/private-qa.env --exercise-mutations
python scripts/phase7_ops.py seed --project-name matchajob-gk-test-16 --env-file C:/path/to/private-qa.env
python scripts/test-gk-live.py --project-name matchajob-gk-test-16 --env-file C:/path/to/private-qa.env --output C:/private/live.json --state C:/private/state.json
python scripts/test-gk-recovery.py --project-name matchajob-gk-test-16 --env-file C:/path/to/private-qa.env --state C:/private/state.json --output C:/private/recovery.json --work-directory C:/private/new-recovery-run --build-restored-stack
```

Không chạy lại recovery trên cùng work directory/project đích đã tồn tại. Không đưa env, dump, token, raw log hoặc CV thật lên Git.
