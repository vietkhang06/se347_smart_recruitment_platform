# Mail/media/DevOps — kiểm thử kỹ thuật

## Phạm vi và cách chạy lại

Nguồn chức năng: mail SMTP sandbox, media storage/API, V13 migration, Compose demo, seed/backup/restore và smoke. Xem `docs/DEPLOYMENT_RUNBOOK.md` để dựng môi trường, và `docs/contracts/phase7-gia-khang-mail-media.md` để nối Auth/Profile/Company.

| Kiểm tra | Lệnh / điều kiện |
|---|---|
| Migration | DB sạch + bản sao synthetic V12→V13; registry SHA256/CRC phải khớp, không sửa V1–V12 |
| Ops guard | `python scripts/test-phase7-ops.py` |
| BE | PostgreSQL test riêng; `mvn -B verify` trong backend; bật GK_SMTP_LIVE và cấu hình Mailpit để không skip SMTP IT |
| FE | `npm ci`, `npm run lint`, `npm test -- --maxWorkers=2`, `npm run build` trong frontend |
| AI | `AI_PROVIDER=deterministic`, `pytest -q tests` trong ai-worker |
| Live HTTP | `scripts/test-gk-live.py`, project riêng `matchajob-gk-test-*`, env riêng, output/state lưu local |
| Recovery | `scripts/test-gk-recovery.py`, source/state của live test, thư mục backup mới, `--build-restored-stack` |
| Ổn định | `scripts/test-gk-system-stability.py`, `--restart-cycles 3 --duration-seconds 600` sau khi fault test hoàn tất |

Chỉ dùng project QA riêng. Các bài live/recovery/restart/GC có thao tác ghi và dừng backend; không chạy vào DB production hay đồng thời với bài khác đang yêu cầu backend liên tục.

## Tiêu chuẩn chính

- JPG/PNG/WebP decode thật; reject fake MIME, SVG/HTML, traversal, oversize và sai quyền. Metadata/checksum/bytes khớp; CV không public.
- DB lỗi không mất ảnh cũ; ảnh còn reference không được xóa; offline GC backup trước cleanup.
- SMTP nhận thư vào inbox QA, link đúng origin; commit mới gửi, rollback không gửi, failure retry có giới hạn và không log token/body.
- Seed hai lần không tạo trùng; backup/restore đối chiếu toàn bảng/schema/FK và CV/media hash/size trước boot, login/download sau boot.
- Thiếu checksum/artifact hoặc object thiếu/hỏng phải fail; lỗi restart không công bố manifest hoàn tất; writer vốn dừng không bị tự start.
- Sau ba restart, đo tải nhẹ >=600 giây: 0 lỗi status/hash, không restart/OOM ngoài dự kiến, p95 HTTP <=2000 ms. Docker exec được đo riêng với HTTP AI.

## Kết quả và giới hạn bằng chứng

**GitHub Actions trên PR #67, commit 55bae74 trước khi lọc tài liệu (12/12/2026):** hai workflow push/pull_request đều PASS cả bốn job.

- BE: **488 unit + 235 integration**, 0 fail/error/skip.
- FE: **33 file / 258 test PASS**, build PASS; lint 0 error / 84 warning.
- AI: **98 PASS**, 2 warning; compose demo/dev config PASS.
- [Workflow pull_request](https://github.com/vietkhang06/se347_smart_recruitment_platform/actions/runs/48939395577) và [workflow push](https://github.com/vietkhang06/se347_smart_recruitment_platform/actions/runs/48939390306).

Số test CI khác working tree phát triển có thêm source/test chưa commit của owner khác. Bằng chứng local 12/12 ở working tree đó: BE 699 PASS, AI 114 PASS; full FE chạy riêng 263 PASS/1 FAIL ở re-login Auth, dù isolated Auth 7/7 PASS. CI PASS không phải bằng chứng đã sửa nguyên nhân lỗi local này.

Kiểm runtime local 12/12: **3 restart, 910 probe/601,12 giây**, p95 HTTP **110 ms**, không lỗi status/hash/restart/OOM ngoài dự kiến. Live **59/59** chạy cùng ngày; recovery **23/23** và fault checks là lượt 08/12. Không gọi số lịch sử là lần chạy mới, không suy ra production capacity từ tải nhẹ.

Compile/package trên cây PR ghép main 8d81b58 và ops 13/13 đã đạt trước khi lọc tài liệu. Việc lọc không đổi source chức năng/test/config chạy ứng dụng. CI của commit mới cần xem trực tiếp trên PR.

## Chưa thuộc nghiệm thu này

Auth/token/OTP/Google, Profile/Company binding và UI cần owner tương ứng nối sau hợp nhất. Legacy DB thật, máy vật lý thứ hai, reviewer độc lập và ba flow trên RC chưa nghiệm thu. Chưa có durable mail outbox; gửi event không đồng nghĩa SMTP delivery. Root cause Vite dev dài giờ và các cảnh báo FE chưa đóng.

Log chi tiết, prompt làm việc, tracking cá nhân và dữ liệu đo từng mẫu được giữ local, không đưa vào repo chung.
