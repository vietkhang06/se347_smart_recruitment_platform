# MatchaJob Deployment Runbook

Runbook này dành cho môi trường demo/test dùng Docker Compose. Không dùng script reset hoặc restore với production.

Từ vòng sửa Gia Khang ngày 08/12/2026, nghiệm thu dùng `compose.demo.yaml`: frontend build bằng Node 24, phục vụ `dist` bằng Nginx non-root, không mount source/node_modules và không chạy Vite tại runtime. `compose.yaml` dành cho HMR/development. Cấu hình này triển khai output theo [hướng dẫn static deployment của Vite](https://vite.dev/guide/static-deploy.html).

## 1. Điều kiện và clone

Cần Git, Docker Desktop/Engine chạy Linux containers, BuildKit và Docker Compose v2. PowerShell 5.1+ và Python 3.11+ (stdlib, không cần pip) cần cho các script seed/backup/restore. Không cần Java, Maven hay Node trên host nếu build/chạy ứng dụng bằng Compose.

```powershell
git clone https://github.com/vietkhang06/se347_smart_recruitment_platform.git
cd se347_smart_recruitment_platform
docker version
docker compose version
```

## 2. Cấu hình

```powershell
Copy-Item .env.example .env
```

Trong `.env`, bắt buộc đổi `POSTGRES_PASSWORD` và `JWT_SECRET` khi không chạy trên máy demo cô lập. Không commit `.env`, API key hoặc backup. Giữ `AI_PROVIDER=deterministic` để smoke test không gọi dịch vụ trả phí.

`.env.example` đã đặt `COMPOSE_FILE=compose.demo.yaml`. Với env cũ, thêm/thay dòng này để các script seed/backup/restore chọn cùng cấu hình demo. Frontend bundle nhận VITE_DATA_SOURCE/VITE_API_BASE_URL lúc build; khi đổi URL API, phải rebuild frontend. `build-config.json` chỉ chứa hai giá trị công khai này và được smoke đối chiếu với env thực, không chứa secret.

Với Spring profile `dev`, dùng `APP_ENV=development` hoặc `dev`; KHÔNG đặt `APP_ENV=test/demo` (backend sẽ từ chối). Tên project test/copy là cách cô lập tài nguyên, không phải giá trị APP_ENV. Backend vẫn dùng profile dev cho demo; cấu hình này chưa phải bản triển khai public Internet đã nghiệm thu HTTPS/auth/provider.

| Service | Host | Nội bộ Compose | Dữ liệu |
|---|---:|---:|---|
| Frontend demo | `5173` | `frontend:5173` | bundle đóng trong image, không bind mount |
| Backend | `8081` | `backend:8080` | CV tại `/data/cv`, ảnh tại `/data/media` |
| PostgreSQL/pgvector | không publish | `database:5432` | volume `<project>_postgres_data` |
| AI Worker | không publish | `ai-worker:8000` | stateless |

Nếu đổi `BACKEND_HOST_PORT`, đổi port trong `VITE_API_BASE_URL` tương ứng. Nếu đổi frontend port, thêm origin tương ứng vào `APP_CORS_ALLOWED_ORIGINS`.

`BACKEND_CONTAINER_PORT` cũng được hỗ trợ: seed/live/recovery tra port nội bộ từ container rồi lấy host mapping thực. Không cần giữ cổng nội bộ 8080; cổng cấu hình phải nằm trong 1–65535 và backend phải đang chạy.

## 3. Build, chạy và kiểm tra

```powershell
docker compose --env-file .env -f compose.demo.yaml config -q
docker compose --env-file .env -f compose.demo.yaml up -d --build --wait --wait-timeout 300
docker compose --env-file .env -f compose.demo.yaml ps
.\scripts\smoke-demo.ps1 -ComposeFile compose.demo.yaml
docker compose --env-file .env -f compose.demo.yaml logs --tail=100 backend ai-worker database frontend
```

Smoke test xác nhận bốn container healthy, frontend trả HTTP, frontend trỏ đúng backend, backend kết nối PostgreSQL/pgvector và AI Worker. Kiểm tra thủ công backend: `Invoke-RestMethod http://localhost:8081/api/actuator/health/readiness`.

Smoke demo kiểm thêm build-config và JavaScript entry/MIME thật. Nếu env khác giá trị đã build, smoke FAIL với yêu cầu rebuild. Route SPA như /login phải trả index, asset thiếu dưới /assets/ phải trả 404.

Backend Dockerfile chỉ chạy `mvn package -DskipTests`, dùng [BuildKit cache mount](https://docs.docker.com/build/cache/optimize/) cho Maven. Không chạy dependency:go-offline vốn tải thêm plugin không cần cho goal package. Build image biên dịch test nhưng không thực thi test; CI/QA chạy `mvn verify` riêng với PostgreSQL test và Mailpit.

Phát triển có HMR dùng launcher, kể cả khi env đang chọn demo:

```powershell
.\scripts\start-dev.ps1 -EnvFile .env -ProjectName matchajob-dev
# Hoặc gọi trực tiếp:
docker compose --env-file .env -f compose.yaml -p matchajob-dev up -d --build --wait
```

Launcher chọn rõ compose.yaml, lấy tên project/port thật và gọi smoke chung; DB/worker không cần publish ra host. `-NoBrowser` dùng cho kiểm thử tự động. Chọn env/host ports khác nhau nếu chạy dev và demo đồng thời. Khi đổi package-lock của dev, rebuild frontend và tạo lại anonymous dependency volume bằng `--renew-anon-volumes` trên đúng project dev; dữ liệu DB/CV/media không cần xóa.

## 4. Migration và seed hiện hành (P7-09/P7-28)

Flyway chạy V1–V13, `validate-on-migrate` giữ bật. V1–V12 giữ nguyên artifact; V13 thêm media_objects. Registry/checksum ở `docs/contracts/phase7-migration-registry.json`. Owner đăng ký version mới trước merge, không sửa migration đã apply hoặc blanket repair/reset DB thật.

Nếu legacy V7 checksum không khớp, dùng `scripts/reconcile-v7-copy.ps1` chỉ trên COPY offline theo guard/hash/index của script. Dump và giữ DB gốc; dry-run trước, `-Apply -ConfirmDatabase` chỉ khi chủ dữ liệu cho phép bản copy. Script không cấp quyền repair DB thật. Ca synthetic V12→V13 không thay nghiệm thu volume legacy thật của nhóm.

Seed mặc định nay dùng API qua `scripts/seed-data.ps1` / `python scripts/phase7_ops.py seed`, Python 3.11+ stdlib. Phải có `GK_SEED_PASSWORD` mạnh trong env private; role/account được đăng ký qua Auth thật. Namespace `gk-demo-*` tạo hai candidate, một employer/company/job, CV PDF/DOCX và ảnh thật. Lần hai giữ object/version/job, không tạo trùng. Login cập nhật last_login_at là thay đổi dự kiến. Có thể bật DemoAuthDataSeeder bằng env riêng để có Admin/tài khoản demo theo policy hiện hữu; không dùng hash giả V8 để login.

```powershell
.\scripts\seed-data.ps1 -ProjectName matchajob-demo -EnvFile .env
```

Script seed SQL legacy users-rỗng không còn là đường mặc định. Không reset DB có dữ liệu để ép seed, không chạy SQL legacy trực tiếp trên schema mới. Tạo project test mới để diễn tập reset/cài sạch.

## 5. Mail, media, backup và restore

### Kiểm tra media khi nâng cấp đến V15

V13 lưu đường dẫn, kích thước và SHA-256 trong `media_objects`. Từ V14, backup còn yêu cầu bảng `media_assets` và kiểm tra từng `storage_key` chưa xóa theo `file_size_bytes`. Bảng này không có hash gốc. Thay bytes cùng kích thước trước backup có thể không bị phát hiện. Manifest ghi SHA-256 của từng tệp khi sao lưu để đối chiếu khi phục hồi. Nếu thiếu bảng, tệp hoặc sai kích thước, dừng rollout và kiểm tra lại DB cùng volume. Không dùng thư mục backup chưa có manifest hoàn tất.

Backup còn kiểm các liên kết `avatar_media_id`, `logo_media_id`, `cover_media_id` với owner/company, purpose, trạng thái xóa và URL. Nếu metadata trái quyền hoặc không đồng bộ, script dừng trước khi ghi manifest; sửa dữ liệu trên bản sao QA và chạy lại, không bỏ qua guard. Tái lập nhanh bằng `python scripts/test-phase7-ops.py`; case `test_wrong_owner_media_binding_aborts_backup_without_pass_manifest` xác nhận cả lỗi lẫn việc backend được khởi động lại.

Với mọi `media_assets` chưa xóa, backup còn xác nhận URL khớp ID, storage key thuộc đúng type/ID, avatar không gắn company và ảnh công ty thuộc owner của company. Các bản ghi chưa được bind cũng được kiểm tra để metadata trái quyền không lọt vào bản backup.

Trên project QA synthetic, chạy thêm `python scripts/test-p8-media-assets-live.py --project-name matchajob-gk-test-... --env-file C:/private/qa.env`. Script tạo tạm metadata sai URL và sai owner công ty, gọi backup thật, đòi không có manifest PASS và writer healthy, rồi xóa từng bản ghi trong `finally`.

Trên project QA cô lập, chạy `python scripts/test-phase7-ops.py`, sau đó dùng seed hai lần và so số dòng từng bảng. Chỉ thời điểm đăng nhập có thể thay đổi khi seed lại. Dùng `test-gk-live.py` tạo state mới rồi truyền cùng state cho `test-gk-recovery.py` với thư mục mới và `--build-restored-stack`. Cả hai script có thao tác dừng dịch vụ. Không chạy đồng thời với writer khác. Đối chiếu schema, FK, nội dung bảng và hash tệp trước khi boot. Sau boot, thử đăng nhập, tải và ghi mới CV/ảnh.

Nếu cần rollback, giữ nguyên nguồn, dừng ghi, khôi phục bản sao trước nâng cấp vào project trống với image và cấu hình đúng phiên bản. Chỉ chuyển lưu lượng sau khi đối chiếu dữ liệu và smoke đạt. Bản sao tạo sau nâng cấp không thay thế bản sao trước nâng cấp.

### Backup trước V13: tooling V12 riêng, không dùng format 2

Format 2 chỉ dùng khi Flyway history thành công ở V13+ và có bảng media_objects, đúng một cv_storage và media_storage của project. Tool kiểm trước khi tạo output hoặc dừng writer. V12 bị từ chối rõ ràng; V13 thiếu media table/volume là lỗi, không được coi là legacy hợp lệ. Không tạo media giả hoặc manifest format 2 rỗng để vượt guard.

Tooling V12 được pin tại commit **8d81b582f07b99e16fa2db0a760d63dfaf96b18c** (trước PR #67): scripts/backup-demo.ps1, restore-demo.ps1 và verify-cv-objects.ps1/.sh. Legacy manifest dùng postgresSha256/cvArchiveSha256 và cv-storage.tar.gz, không phải format 2. Chỉ restore bằng công cụ tương ứng; không nạp vào restore format 2.

Xuất source cũ vào thư mục mới để không checkout đè workspace đang phát triển:

```powershell
$legacyArchive = Join-Path $env:TEMP 'matchajob-v12-tools-8d81b58.zip'
$legacyTools = Join-Path $env:TEMP 'matchajob-v12-tools-8d81b58'
# Chọn tên mới nếu file/thư mục đã tồn tại, không overwrite.
git archive --format=zip --output=$legacyArchive 8d81b582f07b99e16fa2db0a760d63dfaf96b18c
Expand-Archive -LiteralPath $legacyArchive -DestinationPath $legacyTools
foreach ($relative in @('compose.yaml','docker/postgres/01-init-test-db.sh','scripts/backup-demo.ps1','scripts/restore-demo.ps1','scripts/verify-cv-objects.ps1','scripts/verify-cv-objects.sh')) {
    if (-not (Test-Path -LiteralPath (Join-Path $legacyTools $relative) -PathType Leaf)) {
        throw "Incomplete V12 archive. Missing regular file $relative"
    }
}
```

Nếu Docker báo `01-init-test-db.sh: Is a directory`, bỏ lần dựng đó khỏi kết quả nghiệm thu. PostgreSQL có thể báo healthy sau restart dù đã bỏ qua bước init. Trích toàn bộ commit vào thư mục mới, kiểm tra các file trên và dùng tên project trống khác để restore. Không dùng lại volume đã khởi tạo dở.

Với nguồn V7, giữ riêng dump và CV gốc. Chạy quy trình đối chiếu V7 trên bản sao trước khi đưa bản sao tới V12. Ghi lại hash image backend V12 và tạo snapshot V12 khi đã dừng writer. So fingerprint của snapshot với project phục hồi trước lần đăng nhập đầu tiên. Sau khi thử nâng cấp, dừng writer mới, chuyển sang project đã phục hồi với đúng image V12, kiểm tra Flyway vẫn ở V12 và tải CV theo ID cũ. Restart rồi lặp lại phép thử. Nếu nguồn không có CV, ghi rõ CV nào được thêm trên bản sao để thử tải. Quay về V12 không đồng nghĩa đã thử quay về V7.

Chỉ chạy trên project synthetic hoặc copy được phép; operator xác nhận tên project/DB/volume trước ghi. Dùng env private đường dẫn tuyệt đối, COMPOSE_FILE trỏ rõ compose.yaml của bản V12 (không compose.demo.yaml mới). Chọn ports/API/CORS riêng khi restore. Không đưa env/dump/backup lên Git.

Quy trình thực thi:
1. Preflight DB bằng SQL `SELECT version,checksum,success FROM flyway_schema_history ORDER BY installed_rank`; kiểm `to_regclass('public.media_objects')`, volume labels và CV metadata. Nếu history lỗi/drift hoặc CV hash sai thì dừng, không tự repair/normalize.
2. Dừng **mọi writer** của copy V12 trước backup và giữ dừng đến rollout. Chạy pinned backup bằng PowerShell với `-ProjectName`, `-EnvFile` tuyệt đối và `-OutputDirectory` mới. Khi writer đã dừng, pinned backup không tự bật lại writer.
3. Kiểm SHA256 dump/archive theo legacy manifest và pinned verify-cv-objects. Restore diễn tập bằng pinned restore vào **project mới chưa có container/volume**; kiểm count + CV hash/size. Trước boot/login, so thêm toàn bảng/schema/FK: `Ops(...).fingerprint()` của tooling hiện tại là thao tác đọc và không đòi media; lưu fingerprint V12 nguồn và so với copy đã restore khi cả hai writer dừng. Count bốn bảng của legacy manifest không thay đối chiếu toàn DB này.
4. Giữ image/tag V12 và backup đã verify. Boot thử bản V12 trên copy restore, login/download CV nếu có tài khoản fixture hợp lệ; nếu chưa chạy phải ghi NOT_RUN, không suy ra từ pg_restore.
5. Chỉ khi backup/restore đã verify mới rollout image V13 trên copy, cùng env/DB/CV volume, thêm media_storage mới. Flyway migrate/validate, đối chiếu dữ liệu cũ trước thao tác app, media API và smoke; sau đó backup format 2.
6. Nếu migration/smoke thất bại: dừng rollout/writer. Không sửa V1–V12/V13 đã apply, không Flyway repair/reset hay down -v. Phục hồi image V12 + DB + CV đồng bộ từ backup V12 vào project mới được phép; không boot image V13 tự migrate bản rollback. Snapshot V13 chỉ restore bằng tooling format 2 cùng media. Giữ volume lỗi để điều tra, không ghi đè DB gốc.

Lệnh pinned backup/restore phải chạy từ source cũ; ví dụ (các giá trị là project QA riêng):

```powershell
& "$legacyTools/scripts/backup-demo.ps1" -ProjectName matchajob-copy-v12-test -EnvFile C:/private/v12.env -OutputDirectory C:/private/backup-v12-run1
& "$legacyTools/scripts/restore-demo.ps1" -ProjectName matchajob-restore-v12-test -EnvFile C:/private/v12-restore.env -BackupDirectory C:/private/backup-v12-run1
```

Tool pinned không thay phê duyệt thao tác DB thật. Quy trình này chưa nghiệm thu DB legacy của nhóm nếu chỉ chạy synthetic.

Mail QA: `docker compose --env-file .env -f compose.demo.yaml --profile qa-mail up -d --build --wait`. Bật MATCHAJOB_MAIL_ENABLED, SMTP_HOST=mailpit, SMTP_PORT=1025; UI/SMTP host chỉ bind localhost qua MAILPIT_HTTP_PORT/MAILPIT_SMTP_PORT. Không relay ra Internet. SMTP/TLS/auth/sender/FE base URL theo .env.example. TLS bật sẽ require STARTTLS. Mailpit image pin digest v1.27.11. Adapter không tự làm token/OTP/Auth; contract và giới hạn retry ở `docs/contracts/phase7-gia-khang-mail-media.md`.

Ảnh validate JPG/PNG/WebP và được lưu riêng `/data/media` trong media_storage; CV private `/data/cv` trong cv_storage. API media và contract binding cho Phúc Khang/FE ở tài liệu contract. Tombstone không xóa bytes ngay; `phase7_ops.py gc_media` dry-run, `--apply` chỉ khi writer backend đã dừng và tool tạo recovery backup trước cleanup unbound/deleted quá24h.

Backup format2 dừng mọi backend replica của project; operator phải dừng các writer ngoài app nếu có. Chụp tất cả public table/schema/count/content SHA256, references CV/media, custom PostgreSQL dump và hai archive, đối chiếu mỗi object size/hash. Backend được start lại trong finally khi trước đó đang chạy. Backup lỗi không tạo manifest PASS. Cần thư mục output mới.

Backup chờ backend vốn đang chạy trở lại healthy trong tối đa 180 giây trước khi công bố manifest hoàn tất. Nếu restart lỗi, lệnh trả nonzero, giữ dump/archive để chẩn đoán nhưng không ghi manifest hoàn tất. Writer vốn đã dừng vẫn được giữ dừng để offline GC không mở lại cửa ghi bất ngờ.

```powershell
.\scripts\backup-demo.ps1 -ProjectName matchajob-demo -EnvFile .env -OutputDirectory backups/p7-run1
.\scripts\restore-demo.ps1 -ProjectName matchajob-restore-test -EnvFile .env.restore -BackupDirectory backups/p7-run1
docker compose --env-file .env.restore -f compose.demo.yaml -p matchajob-restore-test --profile qa-mail up -d --build --wait
```

Restore chỉ nhận project mới chưa có container/volume, kiểm checksum và an toàn archive trước ghi, đối chiếu toàn bảng/schema và CV/media trước app boot. Sau đó phải boot/login/download bằng HTTP để xác nhận. Dump/backup riêng tư không đưa Git. Backup format1 cũ không chứa media/whole-table fingerprint nên không dùng để ký gate format2; giữ artifact cũ và dùng công cụ phiên bản tương ứng khi phục hồi lịch sử.

Manifest format2 bắt buộc có đúng ba checksum postgres.dump, cv.tar.gz và media.tar.gz. Thiếu/thừa hoặc khác hash bị từ chối trước khi tạo tài nguyên đích.

Sau restore phải kiểm **quyền ghi** bằng account QA: POST media avatar và CV mới, sau đó GET/download và so SHA256 của cả hai. `scripts/test-gk-recovery.py` thực hiện các bước này sau kiểm equality trước boot và login/download ảnh/CV cũ. GET thành công chưa chứng minh appuser ghi được volume. Archive giữ UID/GID/mode nguồn; tool không tự chown hay sửa quyền nguồn. Nếu upload lỗi quyền, dừng nghiệm thu, giữ backup/volume để điều tra UID/GID của image và archive; chỉ sửa ownership offline trên project restore được phép, sau đó chạy lại upload/readback. Không chạy chown/GC đồng thời writer hoặc trên DB/volume thật chưa được phép.

Env restore cần COMPOSE_FILE=compose.demo.yaml và bộ host ports/API URL/CORS riêng. Frontend restore phải được build cho VITE_API_BASE_URL của project restore; dùng lại bundle trỏ port nguồn sẽ bị smoke từ chối. Khi diễn tập bằng test-gk-recovery.py, truyền --project-name cho QA nguồn và --build-restored-stack để chuẩn bị các image đúng project/URL.

Fingerprint schema giữ columns/defaults, FK/CHECK và indexes. Chỉ chuẩn hóa phép ép kiểu tương đương của mảng literal varchar sang text mà PostgreSQL viết lại sau pg_restore, kể cả partial-index predicate; không bỏ điều kiện, giá trị hay tên/index/constraint khỏi đối chiếu.

Môi trường sạch khác trên cùng máy kiểm tính tái lập volume/env; máy vật lý thứ hai và reviewer khác vẫn cần chạy riêng. Không đánh clean-machine/review độc lập PASS chỉ từ máy tác giả.

Các bài acceptance tự động chỉ chạy trên project QA riêng, không dùng project đang có dữ liệu thật:

```powershell
python scripts/test-gk-live.py --project-name matchajob-gk-test-local --env-file .env.qa --output outputs/live-results.json --state outputs/live-state.json
python scripts/test-gk-recovery.py --project-name matchajob-gk-test-local --env-file .env.qa --state outputs/live-state.json --output outputs/recovery-results.json --work-directory backups/new-recovery-run --build-restored-stack
python scripts/test-demo-runtime.py --project-name matchajob-gk-test-local --env-file .env.qa --output outputs/static-runtime-results.json --duration-seconds 1200
```

Tạo thư mục outputs trước và chọn thư mục recovery chưa tồn tại; env QA phải chọn compose.demo.yaml. Recovery diễn tập dừng backend, tạo project restore riêng với cổng cố định được ghi trong script; kiểm tra không trùng project/cổng trước khi chạy. Soak đo static HTTP/assets sau restart, không thay kiểm tải toàn hệ thống hay nghiệm thu Vite dev chạy dài giờ. Technical verification: `docs/qa/devops-mail-media-verification.md`.

## 6. Vận hành và cập nhật

Để kiểm ổn định cả stack sau live/recovery, dùng state từ `test-gk-live.py` trên project QA riêng, sau khi các bài fault đã kết thúc:

```powershell
python scripts/test-gk-system-stability.py --project-name matchajob-gk-test-local --env-file .env.qa --state outputs/live-state.json --output outputs/system-stability-results.json --restart-cycles 3 --duration-seconds 600
```

Bài này restart DB/AI/BE/FE có chủ đích rồi kiểm FE, API thật, SMTP health, CV private/media checksum và AI readiness. Gate đề xuất của bài kiểm tải nhẹ: 0 lỗi status/hash, không restart/OOM ngoài dự kiến, p95 HTTP <= 2000 ms trong ít nhất 10 phút sau restart. HTTP AI được đo ngay trong container; thời gian điều phối Docker exec ghi riêng, không cộng vào gate HTTP. Không coi đây là SLA production hoặc kết luận về Vite dev dài giờ. Không chạy đồng thời backup/fault test đang chủ động dừng backend. Technical verification: `docs/qa/devops-mail-media-verification.md`.

```powershell
docker compose --env-file .env stop
docker compose --env-file .env start
docker compose --env-file .env restart backend
git pull --ff-only
docker compose --env-file .env up -d --build --wait
.\scripts\smoke-demo.ps1
docker compose --env-file .env down
```

`down` giữ volume. Không dùng `down -v` nếu chưa có backup đã restore thử.

## 7. Xử lý lỗi thường gặp

- Port conflict: đổi `FRONTEND_HOST_PORT`, `BACKEND_HOST_PORT` và `VITE_API_BASE_URL`; chạy lại `config -q`.
- Thiếu env: so sánh `.env` với `.env.example`; Compose dừng ngay nếu thiếu password/JWT.
- Database chưa ready: `docker compose logs database`; không đổi password của volume cũ bằng cách chỉ sửa `.env`.
- Backend Maven build lỗi: chạy `docker compose build --no-cache backend` để lấy dòng compile/test đầu tiên; kiểm tra merge marker bằng `rg '^(<<<<<<<|=======|>>>>>>>)' backend`.
- AI Worker lỗi: `docker compose logs ai-worker`; giữ provider deterministic nếu không có API key.
- Volume permission: xác nhận Docker Desktop được phép mount repository; không chạy backend host và container cùng ghi CV volume.
- Health timeout: xem `docker compose ps` và log dependency trước; backend readiness phụ thuộc cả DB và AI.

## 8. Checklist máy sạch

Người kiểm thử khác ghi lại OS, phiên bản Docker/Compose/Python, commit SHA, thời gian từng lệnh và lỗi phát sinh; chỉ dùng repository, `.env.example` và runbook này. Thực hiện: clone → cấu hình env/private GK_SEED_PASSWORD → `config -q` → `up --build --wait --wait-timeout 300` → smoke → seed API hai lần theo mục 4 → upload/đọc CV và ảnh → restart bốn service → smoke → backup format2 → restore vào project riêng → smoke, login và download CV/media đối chiếu hash. Mail QA cần profile qa-mail và env SMTP ở mục 5. Không yêu cầu seed legacy vốn không tương thích điều kiện V8 trên DB mới. Không mang `.env`, volume hoặc image cache từ máy tác giả. Chỉ đánh dấu clean-machine PASS khi người khác đã ghi nhận kết quả thực thi.
