# P6-01 — kiểm chứng deployment, V7, CV storage

Lưu ý: đây là báo cáo lượt triển khai đầu. Các fault test sau đó phát hiện lỗi bổ sung; xem [phân tích và tái nghiệm thu sau sửa](P6_01_REMEDIATION.md) để đọc trạng thái mới, không dùng kết quả happy path cũ làm kết luận cuối.

Ngày: 01/12/2026. Owner task: Phạm Ngọc Gia Khang. Deadline ảnh task: 02/12/2026.
Nhánh: `feat/p6-01-devops-v7-cv-storage`. Base: `445575b645cb2cfd796181204b74b53ee290fe2c`.
Thay đổi hiện ở working tree, chưa commit/push; không coi base SHA là commit chứa bản sửa.

Nguồn task: ảnh P6-01 người dùng gửi. [Google Sheet](https://docs.google.com/spreadsheets/d/1PXnlSEO2Y3vWtMdw_FgchkeWld4npWnmac-xDUZLEo4/edit?gid=846695349#gid=846695349) không đọc được qua cả trang và CSV export, không tự cập nhật trạng thái Sheet.
Repo thực hiện: `D:\UIT-2026_2027_HK1\Cn web\DoAnCuoiKy\1.12.2026\se347_smart_recruitment_platform`.
Evidence riêng tư nằm cạnh repo: `..\p6-01-verification-20261201\`; env, dump và token không đưa vào Git.

## GAP trước khi sửa

| Hạng mục | Bằng chứng hiện trạng | Thiếu sót/hành động |
|---|---|---|
| Docker/Compose | 4 service, named DB/CV volumes, dependency readiness đã có | Port health backend hardcode; grace period không đủ trên máy đang tải nặng |
| Environment | Env mẫu và SecurityProfileValidator đã có | APP_ENV chỉ nhận dev/development/prod/production; ghi rõ, không dùng test/demo |
| Health | Readiness kiểm tra DB/vector/AI, smoke script có sẵn | HTTP timeout 5s/cold-start gây false negative; điều chỉnh hữu hạn, vẫn cần readiness thật |
| Migration | V1–V10, validation bật | V7 đã đổi sau phát hành; giữ nguyên file, bổ sung reconciliation có guard trên copy |
| Seed/reset | V8 + seed/reset scripts đã có | Legacy seed bị V8 làm SKIP nhưng vẫn copy CV/PASS; sửa fail-fast; không reset dữ liệu |
| PostgreSQL backup | pg_dump custom format + SHA256 có sẵn | Stop writer chưa kiểm tra exit code; bổ sung kiểm tra |
| CV backup | Named volume + archive + references manifest đã có | Tái sử dụng; kiểm tra lại restore/checksum/download thực tế |
| Recovery | Restore từ chối overwrite project có volume | Copy archive chưa kiểm tra exit code; bổ sung kiểm tra |
| README/Runbook | Runbook cũ có hầu hết quy trình | Clone/path sai, seed claim không đúng V8, thiếu quy trình V7/cold start |
| Smoke/CV | Scripts + CV unit/IT + PDF/DOCX fixture đã có | CV restart bỏ qua env/project; thêm acceptance HTTP thật và đối chiếu persistence |

## Các sửa đổi và phạm vi

- Giữ nguyên toàn bộ migration đã phát hành và API contract. Không tắt Flyway validation, không blanket repair.
- `reconcile-v7-copy.ps1/.sql`: chỉ cho project copy/test/restore có backend dừng; dry-run mặc định; xác minh hash V7 và 6 index đúng định nghĩa. Apply cần tên DB xác nhận và backup archive hợp lệ; transaction chỉ đổi checksum V7 đã biết.
- `test-v7-reconciliation.py`: kiểm tra dry-run, xác nhận sai, checksum lạ, index drift, idempotence và giữ history khác.
- Compose: pg_isready qua TCP; backend health dùng đúng biến port; grace backend 180s; frontend grace 60s/timeout 10s. Đây không thay thế kiểm tra readiness/luồng thật.
- `test-cv-storage.ps1`: truyền đúng project/env khi recreate, so sánh count/version active sau đó. `test-p6-01.py`: đăng ký, CV, apply/matching và restart qua HTTP/Docker thật, stdlib, không thêm dependency.
- Seed legacy dừng nếu thiếu metadata fixture, không copy file mồ côi/PASS giả. Không xây lại bộ seed của owner khác.
- Backup/restore bổ sung kiểm tra lỗi dừng writer/copy archive/restart, tái sử dụng cơ chế hiện có.
- README/Runbook/prompt được cập nhật. Các env/dump/helper audit nằm ngoài repo.

## Kết quả thực thi

Không dùng tình trạng container build để thay bằng PASS. Artifact có hậu tố `initial`, `before-health-fix` và log lỗi ban đầu được giữ để phân biệt các vòng chưa đạt với vòng cuối.

| Điều kiện | Trạng thái | Bằng chứng |
|---|---|---|
| Compose config + 3 image build | PASS | `docker compose ... config --quiet`, build exit 0 (cache được tái sử dụng, không phải no-cache clean build) |
| DB rỗng V1–V10 | PASS | Log backend mới: applied 10 migrations, validation vẫn bật |
| V7 reconciliation guards/idempotence | PASS | `v7-tests.json`: 11 assertions; `guard-checks.json`: live/running-backend bị từ chối |
| Upgrade bản sao DB cũ V7→V10 | PASS | `legacy-upgrade-proof.txt`; validate 10, applied V8–V10 |
| Bảo toàn dữ liệu cũ | PASS | `legacy-data-comparison.json`: 33 bảng, tất cả hàng cũ được giữ; 45 FK validated |
| Seed legacy fail-fast, không thêm orphan | PASS | `guard-checks.json`: counts `[10,17,6]` và 6 đường dẫn CV giữ nguyên trước/sau lỗi có chủ đích |
| Bốn service healthy + smoke cuối | PASS | `smoke-final.log`, `copy-four-healthy.txt`, `copy-smoke.log`; source test/copy đều 4/4 |
| CV/API/restart | PASS | `live-tests.json`: 37/37 assertions HTTP/Docker, metadata/count/active/download SHA256 giữ nguyên |
| Backup/restore + API download | PASS | `backup-final.log`, `restore-final.log`, `restore-integrity.json`, `restore-api.json`; chi tiết bên dưới |
| Targeted backend regression | PASS | Java 21, DB PostgreSQL riêng `matchajob_test`: Surefire 33/33 + Failsafe 19/19, Maven BUILD SUCCESS |
| Frontend lint/build | PASS | Node 22: exit 0/0, build 3.92s; cảnh báo JS chunk >500kB chưa tối ưu ngoài scope |
| Full frontend tests (workers=2, 5s mặc định) | FAIL | `frontend-tests.log`: 200/212 pass, 12 fail (10 timeout, 2 không tìm thấy DOM mong đợi) |
| Chạy lại đúng 7 file frontend lỗi | PASS | `frontend-targeted.log`: 43/43, workers=1, testTimeout=15000ms; không đổi source test/UI |
| Browser thật | PASS | Login → profile/CV versions → download PDF; `browser-cv-versions.png`, trace nhận download `cv_en_backend.pdf` |
| Script CV recreate đúng project/env | PASS | `cv-recreate.log`: upload/preview/version/active/checksum và cả 2 CV tồn tại sau force-recreate backend restore; source deployment không bị recreate |
| Người khác triển khai máy sạch | BLOCKED | Chưa có người/máy thứ hai xác nhận |
| Public VPS/domain production | BLOCKED | Chưa cung cấp đích triển khai, DNS/TLS/secret; deployment hiện tại là local Docker dev/demo |

## Ghi nhận các vòng chưa đạt

- Env thử nghiệm đầu tiên của tác giả đặt `APP_ENV=test`, bị SecurityProfileValidator từ chối. Đã đổi thành `development`; không sửa security guard để chấp nhận cấu hình sai.
- Harness mới ban đầu đọc sai `overall_score`; contract thật là `overallScore`. Sửa harness, giữ log lỗi ban đầu, không sửa API đang đúng.
- Backend cold start được quan sát 151–181s (process tới 189s), làm grace 120s + retry không đủ ở một vòng; có lần Compose exit 1 dù sau đó backend healthy. Đã điều chỉnh health và yêu cầu chạy lại gate cuối.
- Vite dev cold optimizer/HTTP có lúc vượt timeout 5s. Lần mở browser trùng lúc restart gặp ERR_EMPTY_RESPONSE; không ghi nhận là browser PASS.
- Ghi log backup bằng redirect `2>&1` trong PowerShell 5.1 + `ErrorActionPreference=Stop` khiến progress stderr của Docker bị coi là lỗi. Đã chạy lại với capture ở process cha (không ghép native stderr trong pipeline PowerShell); backup/restore exit 0. Helper API restore ban đầu chưa parse MIME `application/vnd.spring-boot.actuator.v3+json`; đã sửa helper ngoài repo và chạy lại thành công, không sửa API.

## Dữ liệu, khôi phục và thời gian

- Thời gian `up` tới đủ 4 healthy ở vòng env đúng đầu tiên: **258.261s** (`startup-corrected-time.txt`), gồm recreate/khởi động trên máy đang chạy nhiều dự án. Đây không phải benchmark clean-machine/no-cache. Backend cold-start cần grace lớn hơn cũ; vòng cuối health đã thực thi PASS.
- Upgrade copy: 33 bảng cũ được so sánh theo multiset `MD5(row(...))` trên các cột cũ, mọi hàng cũ được giữ sau V8–V10. Đây là đối chiếu dữ liệu vận hành, không phải chữ ký bảo mật. Các hàng seed mới được phép bổ sung; không coi tổng count phải bằng tuyệt đối sau migration có seed.
- Backup snapshot: **10 users, 17 jobs, 3 applications, 6 CV versions/6 file**; stop backend writer trước dump và archive. Backup 16.78s, restore 42.48s.
- Restore trước khi boot/login: **34/34 bảng khớp count và MD5 nội dung JSON đã sắp thứ tự**, 45/45 FK validated, **6/6 file ở mỗi môi trường** khớp SHA256 metadata (12 phép đối chiếu source/restore), giữ object key/version ID.
- Deployment restore đạt 4/4 healthy sau 125.39s. API restore: readiness UP, login thật, 2/2 CV PDF/DOCX của candidate nghiệm thu tải đúng bytes/checksum, PDF cũ vẫn active. Kiểm tra table equality được làm TRƯỚC login để không lẫn thay đổi `last_login_at` hợp lệ.
- Browser source test đã thấy PDF mặc định + DOCX extracted; bấm tải PDF nhận thông báo `Đã tải tệp CV.` và sự kiện download. Screenshot chỉ dùng tài khoản synthetic.
- Test bổ sung `test-cv-storage.ps1 -RecreateBackend` PASS trên project restore bằng một candidate synthetic mới, không dùng candidate gốc. Do tạo thêm fixture SAU kiểm tra equality/restore API nên DB restore lúc kết thúc không còn bằng snapshot về tổng count; không được so lại count mới rồi coi backup lỗi. Source snapshot 6 CV không bị test này sửa.

## Lệnh chính đã chạy

Chạy từ root repo. `test.env`, `copy.env`, `restore.env` là env synthetic riêng ngoài Git, không phải prerequisite bí mật được phép mang lên production. Clone mới cần tự tạo từ `.env.example` như runbook.

```powershell
git switch -c feat/p6-01-devops-v7-cv-storage
docker compose --env-file ../p6-01-verification-20261201/test.env -p matchajob-p6-test-20261201 config --quiet
docker compose --env-file ../p6-01-verification-20261201/test.env -p matchajob-p6-test-20261201 build
docker compose --env-file ../p6-01-verification-20261201/test.env -p matchajob-p6-test-20261201 up -d --wait --wait-timeout 300
python scripts/test-v7-reconciliation.py --env-file ../p6-01-verification-20261201/copy.env --project-name matchajob-p6-copy-20261201 --output ../p6-01-verification-20261201/v7-tests.json
python scripts/test-p6-01.py --env-file ../p6-01-verification-20261201/test.env --project-name matchajob-p6-test-20261201 --base-url http://localhost:48281/api --output ../p6-01-verification-20261201/live-tests.json
.\scripts\smoke-demo.ps1 -EnvFile ../p6-01-verification-20261201/test.env -ProjectName matchajob-p6-test-20261201
.\scripts\backup-demo.ps1 -EnvFile ../p6-01-verification-20261201/test.env -ProjectName matchajob-p6-test-20261201 -OutputDirectory ../p6-01-verification-20261201/recovery-backup
.\scripts\restore-demo.ps1 -EnvFile ../p6-01-verification-20261201/restore.env -ProjectName matchajob-p6-restore-test-20261201 -BackupDirectory ../p6-01-verification-20261201/recovery-backup
git diff --check
```

Trên image build stage `matchajob-p6-backend-tests` nối mạng `matchajob-p6-test-20261201_matchajob_network`, JDBC `jdbc:postgresql://database:5432/matchajob_test`, credentials synthetic lấy từ env test; lệnh Maven/kết quả có trong `backend-gate.log` tại máy (zip chỉ kèm summary), gate backend:

```text
mvn -B -Dtest=CvStorageServiceTest,CvControllerTest,CvHttpContractTest,CvSecurityHttpTest,CvProcessingPersistenceServiceTest -Dit.test=CvStorageIT,CvProcessingIT,CvProcessingConcurrencyIT verify
```

Trên image frontend Node 22: `npm run lint`; `npm test -- --maxWorkers=2`; `npm run build`. Rerun 7 file lỗi: `npm test -- --maxWorkers=1 --testTimeout=15000` kèm đúng 7 đường dẫn trong `frontend-targeted.log`. Không tăng timeout trong source để đổi kết quả gate mặc định; hai cấu hình chạy có kết quả riêng. Việc rerun đạt là bằng chứng phù hợp lỗi tài nguyên/timing, chưa chứng minh nguyên nhân duy nhất vì thay cả worker count lẫn timeout.

## Bàn giao

- Deployment test giữ chạy: frontend `http://localhost:45175`, backend `http://localhost:48281/api/actuator/health/readiness`. Dùng project `matchajob-p6-test-20261201` và env ngoài Git nói trên cho lệnh vận hành; không nhầm với project cũ `matchajob-demo` ở port 8081.
- Copy/restore phục vụ test đã được dừng sau khi lưu bằng chứng; volume và backup giữ nguyên, không xóa. Không thay đổi container/volume dự án khác.
- Source sửa: `.gitignore`, `README.md`, `compose.yaml`, `docs/DEPLOYMENT_RUNBOOK.md`, `scripts/backup-demo.ps1`, `scripts/restore-demo.ps1`, `scripts/seed-data.ps1`, `scripts/smoke-demo.ps1`, `scripts/test-cv-storage.ps1`.
- File mới: prompt và báo cáo này; `scripts/reconcile-v7-copy.ps1`, `scripts/reconcile-v7-copy.sql`, `scripts/test-p6-01.py`, `scripts/test-v7-reconciliation.py`.
- Tái sử dụng: V1–V10, Dockerfiles, health readiness, seed V8, fixture PDF/DOCX, CV service/API, backup/restore/volume và các CV tests sẵn có. Không thêm dependency/plugin, không đổi API hoặc nghiệp vụ module khác.
- Kết luận: các luồng nghiệm thu P6-01 trên môi trường cô lập đã có bằng chứng PASS. **Không ký PASS toàn dự án**: full frontend gate đầu FAIL và clean-machine người khác/public deployment chưa được xác nhận. Chủ sở hữu frontend cần kiểm tra độ ổn định gate 5s khi chạy cạnh các workload khác; không có bằng chứng cần sửa nghiệp vụ auth/UI trong task này.

## Giới hạn và phối hợp owner

DB nguồn `matchajob-demo-database-1` chỉ được đọc/dump; history vẫn V7 checksum cũ, không tự repair hoặc thay volume của deployment cũ. Bản sao được kiểm chứng riêng. DB nguồn hiện có **0 CV metadata**, nên không thể tuyên bố download CV cũ từ DB nguồn đã PASS; persistence/restore được kiểm thử bằng CV synthetic PDF/DOCX trên project riêng.

Đây là task P6-01 của Gia Khang; schema cần Phúc Khang/HGK/Đại Hưng review, auth/CV/matching owners review contract/quyền nếu có lỗi thực tế liên quan. AI provider dùng deterministic thật qua HTTP (không phải mock/stub trong deployment), không chứng minh chất lượng LLM/provider trả phí.

Compose dùng Vite dev server/profile dev, không đủ để công bố production security. Reset guard vẫn dựa tham số/tên project của người gọi, chưa phải chứng nhận môi trường: không chạy reset với DB cần giữ. Full-repo audit 30/11 có findings riêng; không chuyển tất cả thành PASS từ gate P6 này.

Tham khảo nguyên tắc checksum/history: [Flyway schema history](https://documentation.red-gate.com/flyway/flyway-concepts/migrations/flyway-schema-history-table), [Flyway validate](https://documentation.red-gate.com/flyway/reference/commands/validate). Tool copy là reconciliation giới hạn của dự án, không phải gọi lệnh Flyway repair toàn bộ.
