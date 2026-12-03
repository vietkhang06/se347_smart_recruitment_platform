# MatchaJob Deployment Runbook

Runbook này dành cho môi trường demo/test dùng Docker Compose. Không dùng script reset hoặc restore với production.

## 1. Điều kiện và clone

Cần Git, Docker Desktop/Engine chạy Linux containers và Docker Compose v2. PowerShell 5.1+ cần cho các script quản trị. Không cần cài Java, Maven, Node hay Python nếu chỉ chạy bằng Compose.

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

Với Spring profile `dev`, dùng `APP_ENV=development` hoặc `dev`; KHÔNG đặt `APP_ENV=test/demo` (backend sẽ từ chối). Tên project test/copy là cách cô lập tài nguyên, không phải giá trị APP_ENV. Compose này chạy Vite dev server và profile dev, không phải cấu hình production/public Internet.

| Service | Host | Nội bộ Compose | Dữ liệu |
|---|---:|---:|---|
| Frontend | `5173` | `frontend:5173` | bind mount source |
| Backend | `8081` | `backend:8080` | CV tại `/data/cv` |
| PostgreSQL/pgvector | không publish | `database:5432` | volume `<project>_postgres_data` |
| AI Worker | không publish | `ai-worker:8000` | stateless |

Nếu đổi `BACKEND_HOST_PORT`, đổi port trong `VITE_API_BASE_URL` tương ứng. Nếu đổi frontend port, thêm origin tương ứng vào `APP_CORS_ALLOWED_ORIGINS`.

## 3. Build, chạy và kiểm tra

```powershell
docker compose --env-file .env config -q
docker compose --env-file .env up -d --build --wait --wait-timeout 300
docker compose --env-file .env ps
.\scripts\smoke-demo.ps1
docker compose --env-file .env logs --tail=100 backend ai-worker database frontend
```

Smoke test xác nhận bốn container healthy, frontend trả HTTP, frontend trỏ đúng backend, backend kết nối PostgreSQL/pgvector và AI Worker. Kiểm tra thủ công backend: `Invoke-RestMethod http://localhost:8081/api/actuator/health/readiness`.

## 4. Migration, seed và reset demo

Flyway tự chạy V1–V10 khi backend khởi động; giữ `validate-on-migrate: true`. Không sửa migration đã phát hành. V8 đã seed taxonomy/jobs và tài khoản hệ thống, nên bảng `users` không còn trống trên DB mới. Script seed legacy chỉ ghi khi `users` trống; nếu bị SKIP hoặc thiếu metadata fixture, script sẽ FAIL trước khi copy CV, không báo PASS giả. Không reset DB hiện có để ép seed. Để kiểm thử deployment hiện tại, đăng ký tài khoản synthetic qua API bằng script P6 bên dưới; không dùng mật khẩu mặc định trên môi trường public.

Không chạy legacy seed như bước bắt buộc trên schema hiện tại có V8. Luồng tạo fixture qua API ở mục 4.2 đã được kiểm chứng; positive/idempotence của legacy seed trên schema này chưa được nghiệm thu.

Reset chỉ nhận nhãn môi trường `demo` hoặc `test` do người gọi truyền vào, từ chối tên project có dấu hiệu production, yêu cầu nhập `RESET <project>` và chỉ xóa volume PostgreSQL của đúng Compose project. Đây KHÔNG phải cơ chế xác thực môi trường thực tế: chỉ dùng project disposable đã xác nhận đúng volume. CV volume được giữ lại. Không dùng `-Force` với dữ liệu cần giữ.

Reset và seed lại chưa được nghiệm thu trên schema hiện tại; không sử dụng chuỗi reset → legacy seed để chuẩn bị môi trường bàn giao. Tạo project/volume mới và fixture qua API thay vì xóa dữ liệu đang dùng.

### 4.1. V7 checksum mismatch trên database cũ

Nguyên nhân đã tái hiện: V7 ở commit `70abcff` có checksum `-642267012`, bản `7cac212` là `805328429`; hiện tại `1971385371`. Khác biệt đã kiểm tra là thêm `IF NOT EXISTS` cho index (V4 đã có `idx_job_skills_skill_id`). Không tắt validation, không xóa history, không `flyway repair` toàn bộ, không đổi file V7 để né lỗi.

Quy trình an toàn: dump DB cũ, restore vào project riêng có chữ `copy`, `test` hoặc `restore`, dừng backend của bản sao, giữ bản gốc nguyên trạng. Script sau CHỈ hỗ trợ bản sao offline. Kiểm tra 6 định nghĩa index btree, known checksum và hash artifact; checksum/schema lạ sẽ bị từ chối. Với `-Apply`, script bắt buộc tên DB xác nhận và tạo/kiểm tra backup trước khi sửa duy nhất checksum V7 trong transaction. Mọi history khác được giữ nguyên; backend vẫn validate toàn bộ migration lúc khởi động.

Ví dụ project kiểm chứng đã chạy (env nằm ngoài Git; tự tạo env từ mẫu với project/DB/port riêng):

```powershell
.\scripts\reconcile-v7-copy.ps1 -ProjectName matchajob-p6-copy-20261201 -EnvFile ..\p6-01-verification-20261201\copy.env
.\scripts\reconcile-v7-copy.ps1 -ProjectName matchajob-p6-copy-20261201 -EnvFile ..\p6-01-verification-20261201\copy.env -Apply -ConfirmDatabase matchajob_p6_copy
python scripts/test-v7-reconciliation.py --project-name matchajob-p6-copy-20261201 --env-file ../p6-01-verification-20261201/copy.env --output ../p6-01-verification-20261201/v7-tests.json
```

Python 3 chỉ cần cho script nghiệm thu bổ sung, không cần để chạy ứng dụng. Test V7 cố ý tạo drift/checksum sai rồi phục hồi TRÊN BẢN SAO, tuyệt đối không chạy trên DB đang dùng. Test chỉ chạy trước khi backend bản sao được bật. Việc thay DB thật bằng bản copy đã xác minh hoặc repair DB thật cần owner chấp thuận riêng, backup nhất quán và maintenance window; script này không tự làm.

### 4.2. Kiểm thử P6-01 trên deployment thật, cô lập

```powershell
python scripts/test-p6-01.py --project-name matchajob-p6-test-20261201 --env-file ../p6-01-verification-20261201/test.env --base-url http://localhost:48281/api --output ../p6-01-verification-20261201/live-tests.json
```

Script chỉ nhận project `matchajob-p6-test-*`, xác minh port local đúng Compose trước khi tạo dữ liệu và restart. Tạo tài khoản ngẫu nhiên qua API, upload PDF/DOCX fixture, kiểm tra MIME/size/quyền/version/active/download, apply/matching và checksum/metadata sau restart 4 service. JWT/mật khẩu không ghi vào evidence. Mỗi lần chạy tạo dataset synthetic mới trong DB test. Muốn kiểm thử riêng backend recreation, `test-cv-storage.ps1` nhận `-EnvFile` và `-ProjectName`; luôn truyền đúng project, candidate test và token qua biến môi trường, không dùng candidate thật.

## 5. Backup và restore

Backup tạm dừng backend để chặn ghi mới, tạo PostgreSQL custom dump và archive CV volume. Trước khi ghi manifest/PASS, script đối chiếu từng `cv_versions.file_path`, `file_size_bytes`, `sha256_hash` với file thực tế qua volume read-only, từ chối thiếu file/sai size/sai SHA256/đường dẫn thoát storage. Backend được bật lại khi script kết thúc, kể cả backup thất bại. Dùng thư mục output mới cho mỗi lần chạy. Cần maintenance window và dừng mọi writer ngoài backend nếu có; không sửa DB/file trực tiếp trong lúc backup.

```powershell
.\scripts\backup-demo.ps1 -EnvFile .env -ProjectName matchajob-demo
```

Restore phải vào project test/restore mới và từ chối volume đã tồn tại. Tạo `.env.restore` từ `.env.example`, đặt project/port khác, rồi dùng thư mục backup vừa tạo:

```powershell
.\scripts\restore-demo.ps1 -BackupDirectory .\backups\<timestamp> -EnvFile .env.restore -ProjectName matchajob-restore-test
docker compose --env-file .env.restore -p matchajob-restore-test up -d --build --wait
.\scripts\smoke-demo.ps1 -EnvFile .env.restore -ProjectName matchajob-restore-test
```

Script restore xác minh checksum dump/archive, số bản ghi chính, số file/reference và nội dung SHA256/size của từng CV so với metadata đã restore. Archive có checksum đúng nhưng chứa CV sai metadata vẫn bị từ chối. Khi restore thất bại, giữ target cô lập để điều tra, không khởi động backend; không retry vào cùng target có volume. Sau restore thành công, đăng nhập API và download CV để kiểm chứng quyền truy cập và nội dung. Restore script không tự xác nhận luồng API.

## 6. Vận hành và cập nhật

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

Người kiểm thử khác ghi lại OS, phiên bản Docker/Compose, commit SHA, thời gian từng lệnh và lỗi phát sinh; chỉ dùng repository, `.env.example` và runbook này. Thực hiện: clone → cấu hình env → `config -q` → `up --build --wait --wait-timeout 300` → smoke → đăng ký tài khoản synthetic/upload CV qua mục 4.2 → restart bốn service → smoke → backup → restore vào project riêng → smoke và download CV. Không yêu cầu seed legacy vốn không tương thích điều kiện V8 trên DB mới. Không mang `.env`, volume hoặc image cache từ máy tác giả. Chỉ đánh dấu clean-machine PASS khi người khác đã ghi nhận kết quả thực thi.
