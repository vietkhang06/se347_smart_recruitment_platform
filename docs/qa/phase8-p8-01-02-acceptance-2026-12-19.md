# Nghiệm thu local P8-01 và P8-02 — 19/12/2026

Nguồn: hàng Phạm Ngọc Gia Khang, Phase 8, sheet gid `846695349`. Nhánh `feat/phase8-media-backup-restore` trong folder chính; Git base `8b8db96c4b98bcdd0b080306cd047f6b1402349b`, có thay đổi local chưa commit. Dữ liệu và tài khoản kiểm thử đều synthetic. Env, dump, archive, fingerprint và log private ở `%TEMP%/matchajob-p8-v12-drill-20261219/`, không đưa vào Git.

| Task | Kết luận trên QA local | Bằng chứng |
| --- | --- | --- |
| P8-01 | DONE | `python scripts/test-phase7-ops.py`: 23/23 PASS. Backup kiểm kê CV, `media_objects`, `media_assets`, hai volume; so size/hash nơi có metadata hash, khóa SHA-256 từng file trong manifest. Ca thiếu file/sai bytes của `media_objects` đã được chạy trên QA ở đợt 18/12: lệnh từ chối, không tạo manifest PASS, writer hồi phục. Guard mới kiểm ảnh `media_assets` chưa xóa kể cả chưa bind: URL, storage key, type, company owner và các liên kết hồ sơ/công ty. `test-p8-media-assets-live.py` gây lỗi metadata trên DB QA, đòi backup từ chối, không có manifest và backend healthy. |
| P8-02 | DONE trên bản sao synthetic | Source V12 từ commit pin `8d81b582f07b99e16fa2db0a760d63dfaf96b18c`, image backend digest `sha256:90f901c49c2fe20cae9652b96c28af477570bc0a26171623a3cbe15628923d86`. V12 login và upload/download CV qua HTTP PASS. Pinned backup DB+CV PASS, manifest: 7 users, 14 jobs, 1 CV. Restore V12 vào project mới: fingerprint toàn bảng/schema/FK/index bằng nhau trước boot; Flyway V12, login/download CV đúng SHA-256 sau boot. Nâng cấp bản sao nguồn lên image V15 digest `sha256:dc8c15cf7db6b53ea45ff687c0dc16110ab12994a7f70f3b34e0d49bf3c3655d`; Flyway validate 15 migration, apply V13–V15. 31/31 bảng V12 không thuộc migration giữ nguyên hash trên các cột cũ; billing_plans 0→5 và company_subscriptions 0→3 là seed dự kiến của V15; checksum Flyway V1–V12 giữ nguyên. Seed hai lần: count mọi bảng không đổi, hash chỉ đổi `users` do `last_login_at`. Backup V15 PASS: 40 bảng, 5 CV, 1 ảnh. Restore V15 vào project mới: toàn bảng/schema/object bằng nhau trước boot; login, tải CV V12 và ảnh cũ đúng hash, upload và tải lại CV/ảnh `media_assets` mới qua HTTP PASS. Diễn tập rollback: dừng writer V15, restart project V12 với đúng image V12; Flyway vẫn V12, login/CV ID cũ/hash đúng PASS. |

## Lệnh kiểm thử có thể chạy lại

```powershell
python scripts/test-phase7-ops.py
python scripts/test-p8-media-assets-live.py --project-name matchajob-gk-test-<id> --env-file C:/private/qa.env
python scripts/phase7_ops.py seed --project-name matchajob-gk-test-<id> --env-file C:/private/qa.env
python scripts/phase7_ops.py backup --project-name matchajob-gk-test-<id> --env-file C:/private/qa.env --directory C:/private/new-backup
python scripts/phase7_ops.py restore --project-name matchajob-gk-restore-<id> --env-file C:/private/restore.env --directory C:/private/new-backup
```

Prompt thực thi và ma trận bước kiểm thử V12→V15→rollback: [phase8-gia-khang-execution-prompts.md](phase8-gia-khang-execution-prompts.md). Runbook operator: [DEPLOYMENT_RUNBOOK.md](../DEPLOYMENT_RUNBOOK.md), mục 5. Mỗi lần restore cần project/thư mục đích mới và env tương ứng đúng compose/image/cổng.

## Giới hạn cần giữ khi dùng dữ liệu thật

`media_assets` V14 không có hash gốc trong DB: trước backup đầu tiên, file bị thay bằng bytes khác cùng size không thể xác định bằng metadata hiện có. Từ manifest format 2 trở đi, SHA-256 của archive và từng object được cố định và kiểm lại khi restore. V12 drill dùng project synthetic trên cùng máy; đây không phải bằng chứng đã rollback DB legacy thật của nhóm hoặc kiểm thử độc lập trên máy thứ hai. P8-03 vẫn có gate FE/CI/kiểm chéo riêng.
