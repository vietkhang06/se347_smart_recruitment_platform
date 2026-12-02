# P6-01 — phân tích điểm chưa đạt và tái nghiệm thu sau sửa

Ngày: 01/12/2026. Owner P6-01: Phạm Ngọc Gia Khang. Nhánh: `feat/p6-01-devops-v7-cv-storage`.
Repo thực hiện: `D:\UIT-2026_2027_HK1\Cn web\DoAnCuoiKy\1.12.2026\se347_smart_recruitment_platform`.
Base HEAD `445575b645cb2cfd796181204b74b53ee290fe2c`; bản sửa trong working tree, chưa commit/push.

**Kết luận: hai lỗi F1/F2 đã khắc phục và được xác minh bằng runtime; chưa đủ điều kiện bàn giao trọn gói vì full frontend còn 2 FAIL và các mục thiếu bằng chứng bên dưới.** Prompt đã tạo và áp dụng: [P6_01_REMEDIATION_PROMPT.txt](P6_01_REMEDIATION_PROMPT.txt).
Bằng chứng lượt mới: `..\p6-01-remediation-20261201\` (cạnh repo). Báo cáo trước sửa: `..\p6-01-retest-20261201\BAO_CAO_NGHIEM_THU_P6_01.md`; giữ nguyên để đối chiếu, không xóa lịch sử lỗi.

## 1. Chính xác chưa đạt ở đâu?

### F1 — Mất DB bị nhận nhầm là mất phiên

Lượt trước: JWT tải CV HTTP 200 → stop DB QA → cùng JWT nhận 401 → bật DB → cùng JWT lại 200, cùng bytes. Readiness 503 và liveness 200 đúng, nhưng API được bảo vệ trả sai loại lỗi.

Nguyên nhân: `JwtAuthenticationFilter` chỉ bắt `DataAccessException`; mở transaction JPA thất bại ném `CannotCreateTransactionException`, thuộc nhánh `TransactionException`. Exception thoát khỏi boundary xác thực. Test regression mới cũng lỗi đúng loại này. Không phải token hết hạn hay người dùng sai quyền.

Ảnh hưởng: `httpClient.js` phát sự kiện hết phiên khi nhận 401 của token hiện hành. Việc logout sai là **suy luận từ code**, chưa đo trực tiếp bằng browser trong lần gây lỗi DB. Sửa ở backend mới đúng gốc, không sửa frontend bỏ qua mọi 401 vì sẽ phá kiểm soát phiên thực sự hết hạn.

Sửa: bắt thêm đúng `CannotCreateTransactionException` tại lookup repository, dùng phản hồi 500 `application/problem+json` đã tồn tại. Không đổi hợp đồng API, không nuốt mọi exception, không thay kiểm tra role/token.

### F2 — Backup có mặt đủ file nhưng nội dung CV sai vẫn được công nhận

Lượt trước: thêm bytes vào đúng một CV synthetic, giữ nguyên metadata; backup vẫn báo PASS. Restore archive đó sang project mới cũng PASS, dù kiểm độc lập có đúng một CV lệch SHA256. Checksum archive/dump đều hợp lệ, nên đây là lỗi nhất quán nội dung, không phải archive hỏng.

Ảnh hưởng: lưu một bản backup không phục hồi được đúng CV gắn với metadata/version/application; có thể đến lúc cần khôi phục mới phát hiện. Count đủ và gzip đọc được không bảo đảm tính đúng của dữ liệu.

Sửa: chung một verifier cho backup và restore, so đường dẫn + size + SHA256 của **từng** reference với file thật. Query/file/hash lỗi đều fail, chặn traversal và symlink escape, volume được mount read-only. Backup chỉ ghi manifest/PASS sau xác minh khi writer đã dừng, luôn bật lại backend trong `finally`. Restore kiểm trước PASS, giữ target sai cô lập và không tự boot application. Chặn ghi đè thư mục backup đã có manifest để không để lại manifest PASS cũ sau retry thất bại.

Giới hạn vận hành: maintenance window phải chặn mọi writer ngoài backend nếu có. Tool không bảo vệ khỏi quản trị viên sửa DB/file trực tiếp trong lúc backup.

### F3 — Seed/reset chưa đủ bằng chứng, không phải một lỗi mất dữ liệu mới

Hai assertion seed hoàn tất của lượt trước FAIL vì chạy legacy seed trên DB đã có V8 và account QA; script có chủ đích SKIP rồi fail-fast khi fixture thiếu. Không phải positive seed đầu tiên hợp lệ, không thể quy thành hai bug dữ liệu. V8 đã tạo user hệ thống nên điều kiện “users trống” không phù hợp luồng cài mới hiện tại.

Chốt không báo PASS giả đã đạt; **seed đầy đủ lần đầu/lặp lại/sau reset chưa được nghiệm thu**. Runbook đã bỏ chuỗi legacy seed/reset khỏi bước triển khai bắt buộc, dùng fixture API của P6 cho kiểm thử hiện tại. Không tự viết lại dataset owner khác hay reset DB thật để ép seed. Nếu nghiệm thu trọn master plan cũ, owner dữ liệu cần thống nhất seed idempotent theo schema V8+, xác thực môi trường reset và chạy lại đủ 7 bước.

Đọc thêm code seed còn thấy một rủi ro tĩnh cần owner dữ liệu xử lý: SQL có 5 CV fixture, PowerShell copy 5 file nhưng chỉ chuẩn hóa hash/size cho 3 ID `...701–703`; hai ID còn lại giữ metadata placeholder. Chưa chạy được positive seed để tái hiện mismatch này nên không ghi thành một lỗi runtime mới đã xác minh. Khi hoàn thiện seed, phải chuẩn hóa cả 5 và chạy verifier mới trước khi báo PASS; không đơn giản bỏ guard `users trống` vì có thể đụng unique/FK với dữ liệu V8.

### F4 — Các bằng chứng chưa có, không được đổi thành PASS

- Clean-machine: thành viên khác chưa triển khai chỉ từ tài liệu; máy Docker hiện tại không thay thế được chữ ký xác nhận đó.
- Database gốc `matchajob-demo` chưa được reconcile/cutover; bản V7 trên **copy** đã kiểm chứng ở lượt trước, không được tự coi DB gốc đã sửa. Cần owner duyệt backup và maintenance window trước can thiệp dữ liệu thật.
- Snapshot legacy có 0 CV metadata: không chứng minh CV thật từ trước V7; chỉ chứng minh fixture synthetic qua restart/restore.
- Public VPS/domain/LLM trả phí chưa có target/quyền/secret. Local Docker dev không phải production public.
- Lượt full frontend trước có 12 test lỗi dưới tải; cần tách lỗi timeout khỏi regression chức năng. Lượt mới chạy full suite một lần với 1 worker/timeout 15s, không skip hay sửa source UI để làm xanh; kết quả phải ghi đúng cấu hình chạy.

## 2. Phạm vi sửa và an toàn

Dùng skill Ponytail: chỉ sửa boundary lỗi DB và integrity của script đã có, tái sử dụng fixture/tests, không thêm dependency/subagent. Tác động đến caller JWT filter, backup, restore, runbook và test; không thay controller, schema, migration hay nghiệp vụ Matching/CV. Giữ 401 cho token sai, 403 cho sai quyền.

Được chạy PowerShell/CMD theo yêu cầu người dùng. Fault injection chỉ trên project `matchajob-p6-test-acceptance-20261201`, dữ liệu synthetic của test; metadata/key/file sau thử luôn khôi phục. Dùng test DB `matchajob_test` riêng cho JUnit IT. Restore tốt dùng `matchajob-p6-restore-fixed-20261201`; restore cố ý sai dùng `matchajob-p6-restore-bad-fixed-20261201`. Không reset/xóa volume, không tác động project khác hoặc DB gốc, không commit/push, không đưa env/token/dump vào Git.

Runbook được điều chỉnh để nói rõ giới hạn seed, maintenance writer và xử lý restore bị từ chối. Skill React Best Practices được dùng bổ sung khi đọc event subscription/điều hướng Auth của test đỏ; không thêm SWR/dependency hay refactor React theo hướng dẫn tối ưu không liên quan. Không thay code/test/config frontend trong lượt này.

## 3. Bảng nghiệm thu sau sửa

| Task | Đã kiểm thử gì | Kết quả thực tế | Lỗi/phần thiếu | ĐẠT/CHƯA ĐẠT/CHƯA XÁC MINH |
|---|---|---|---|---|
| Backend build/deploy | Maven package trong Docker; recreate QA; đối chiếu image ID; readiness | Build exit 0 (288.08s), backend recreate/healthy 123.75s; image đang chạy đúng bản mới | Không phải no-cache build hay public deployment | ĐẠT — local QA |
| JWT/DB outage F1 | Regression mới, security chain, token/quyền; stop/start PostgreSQL thật | JWT regression 11/11; runtime JWT hợp lệ nhận **500** khi DB down, sau recovery cùng JWT nhận 200, count/hash CV giữ nguyên | Chưa đo browser logout trong fault; không cần đổi contract sang 503 | ĐẠT |
| CV happy path/integration | Register/login, PDF/DOCX/extraction, version/active, employer job, search, apply/matching | 37/37 assertion; matching hoàn tất có score thật từ provider deterministic | Không xác minh chất lượng LLM trả phí | ĐẠT |
| CV input/quyền/biên | Thiếu file, MIME/signature, UUID/disposition, JWT giả, sai owner/role, PDF đúng 10 MiB/vượt 1 byte, upload đồng thời | HTTP 400/401/403/404/202/413 theo từng ca; đúng một active; dữ liệu lỗi không sinh metadata bất thường | Không phải stress test nhiều worker/người dùng | ĐẠT |
| AI outage/recovery | Stop AI, đọc CV cũ, upload khi AI down, bật lại chờ retry | Readiness 503/liveness 200, bytes CV cũ nguyên vẹn, không extracted giả, queued CV phục hồi | Provider deterministic | ĐẠT |
| Persistence | Restart cả 4 service; so count/ID/path/hash và active | Trong nhóm 37/37, tải lại hai version PDF/DOCX đúng checksum sau restart; 4 service healthy | Không có CV thật legacy trong snapshot để kiểm | ĐẠT — dữ liệu synthetic |
| Backup F2 | pg_dump + CV; backup hợp lệ, giấu file, đổi bytes giữ metadata | Hợp lệ exit 0; thiếu file và lệch checksum đều exit 1, không ghi manifest PASS; backend được bật lại sau thử lỗi | Cần dừng mọi writer ngoài backend nếu có | ĐẠT |
| Verifier boundaries | Zero CV, đúng object, size-only, hash-only giữ size, missing, CRLF, traversal/symlink escape, key legacy | Shell 7/7; metadata guard 4/4; PowerShell zero-CV 1/1 | Read-only mount; không thực thi key như shell code | ĐẠT |
| PostgreSQL/CV restore F2 | Restore tốt, content hash toàn bộ bảng, FK, từng object, API download, active | **34/34** bảng count/hash trùng điểm backup; **12/12** CV đúng SHA256; **45** FK validated; API tải **5/5** CV đúng hash/size gồm 10 MiB; active giữ nguyên | Restore project riêng, không ghi đè nguồn | ĐẠT |
| Restore guards | Existing volume, archive hash sai, archive cũ có checksum đúng nhưng CV lệch metadata | Cả ba bị từ chối; archive semantic sai không boot backend/AI/frontend; archive checksum sai không tạo volume target | Failed restore target giữ cô lập để điều tra | ĐẠT |
| Backend regression | Unit HTTP/security/storage/persistence và IT PostgreSQL thật | **53 unit + 19 IT = 72 PASS**, 0 fail/error/skip | Không phải full backend suite toàn dự án | ĐẠT — phần liên quan |
| Migration | DB test trống V1–V10; source V7 pin SHA; giữ bằng chứng copy cũ của lượt trước | DB IT áp dụng 10 migration; file V7 không đổi. Lượt trước copy lên V10 và bảo toàn hàng cũ 33 bảng/view, 15 guard checks đạt | Không rerun reconciliation/cutover DB gốc ở lượt sửa này | ĐẠT — DB test/copy, không phải live gốc |
| Seed/reset toàn diện | Đọc lại guard/users/V8/5 fixture; giữ kết quả fail-fast thực thi lượt trước | Chốt từ chối/PASS giả đã đạt; positive seed/lặp lại/reset/seed lại chưa được chạy thành công | Guard seed không phù hợp V8; 5 file nhưng update hash/size 3; reset chưa có environment marker xác thực | CHƯA XÁC MINH — chưa đủ bàn giao mục này |
| Full frontend | 31 file/212 test, 1 worker, không parallel file, timeout Vitest 15s | **210 PASS / 2 FAIL**. Chạy riêng hai file: **11 PASS / 2 FAIL** trên 13 test | Hai assertion điều hướng Auth vẫn đỏ, xem F5; không thể coi tất cả là timeout tải máy | CHƯA ĐẠT |
| Smoke/health | Smoke script, frontend HTTP, readiness, DB/vector/AI, image đúng bản build | Smoke exit 0; **4/4 healthy**, frontend HTTP 200, readiness UP | Local Compose dev, không phải production | ĐẠT |
| Clean-machine, CV thật legacy, public deploy, DB gốc | Không có máy thứ hai/fixture legacy CV/target public/maintenance approval cho DB gốc | Chưa thực hiện các xác nhận này | Không thay bằng kết quả local/copy/synthetic | CHƯA XÁC MINH |

## 4. F5 — hai test frontend vẫn chưa đạt, đã phân tích đến đâu?

1. `frontend/src/tests/auth-policy-401-403.test.jsx:206`: bước nhận banner hết phiên và xóa token đã qua; **bước sau đăng nhập lại** không tìm được `Cổng Nhà tuyển dụng`. Không phải lỗi assertion banner ban đầu. Đã đọc `httpClient`, `AuthContext`, `RequireRole`, `LoginPage`, `authService` và test mock; chưa xác nhận được root cause UI thực tế.
2. `frontend/src/tests/role-candidate-register-prompt03.test.jsx:235`: xử lý 409/focus email đã qua; sau đổi email và submit lại không tìm được heading login `Chào mừng trở lại!`. DOM snapshot tại lỗi vẫn là form tạo tài khoản ứng viên. Đã đọc handler validation/register/navigation và cấu hình mock tương ứng.

Cả hai tái hiện ở full suite (670.02s theo Vitest, 680.2s wrapper) và hai file chạy riêng (75.44s Vitest, 84.66s wrapper). Vì vậy **không kết luận là lỗi ngẫu nhiên chỉ do nhiều worker**, cũng không kết luận đã chứng minh bug production từ mock/jsdom. `testTimeout=15000` không tự thay timeout `findBy` mặc định của Testing Library. Cần phân biệt: callback submit/mock có được gọi lần hai không, pending state/disabled/ref đã nhả chưa, event subscription/restore và React commit có đúng thứ tự không, và browser thực sự có chuyển trang không.

Theo giới hạn hai phương án hợp lý, dừng rerun vô hạn; giữ FAIL và prompt tiếp nhận chi tiết cho owner **Auth/Frontend**, không gán tên thành viên khi chưa xác nhận Sheet. Không sửa nghiệp vụ UI hoặc tăng timeout hàng loạt khi chưa chứng minh gốc lỗi. API register/login/CV/apply/matching thực của P6 đã đạt, nhưng không thay thế hai assertion UI này. Nghiệm thu frontend/luồng Auth chưa được ký.

## 5. Số test và bằng chứng

Các con số là test/assertion đã thực thi, không phải số user/luồng hoàn toàn độc lập. Exit 1 của ca từ chối đúng là PASS cho assertion âm, không phải lỗi sản phẩm.

| Nhóm trong gate chính | PASS | FAIL | ERROR | SKIP | Artifact trong thư mục evidence |
|---|---:|---:|---:|---:|---|
| Backend targeted (53 unit + 19 IT) | 72 | 0 | 0 | 0 | `backend-targeted.log`, `junit-summary.json`, `junit/TEST-*.xml` |
| API + restart | 37 | 0 | 0 | 0 | `live.json`, `live.log` |
| Negative/fault/backup | 56 | 0 | 0 | 0 | `failure-modes.json`, `failure-modes.log`, ba `backup-*.log` |
| Restore + API + guard | 15 | 0 | 0 | 0 | `restore-fixed.json`, `restore-checks.log`, các log restore |
| Verifier shell | 7 | 0 | 0 | 0 | `verifier-final.log` |
| Metadata key guards + finally restore | 4 | 0 | 0 | 0 | `metadata-guards.json`, log legacy/traversal/outside key |
| PowerShell zero-CV | 1 | 0 | 0 | 0 | `zero-cv-ps-final.log` |
| Full frontend | 210 | 2 | 0 | 0 | `frontend-full-serial.log` |
| **Tổng gate chính** | **402** | **2** | **0** | **0** | **404 checks, gate FAIL**; `final-gate.json` |

Chẩn đoán bổ sung hai file frontend: **11 PASS / 2 FAIL / 0 ERROR / 0 SKIP**, không cộng vào tổng chính vì trùng test của full suite. Host JWT regression 11/11 chạy đầu tiên cũng không cộng lần hai. 15 guard V7 và các chứng cứ lượt trước không nhập tổng mới. Compose/smoke/build là command checks, ghi exit riêng, không tự biến thành số JUnit test.

Command check bổ sung `check_backup_target.py` đạt: gọi backup vào thư mục đã có manifest bị từ chối exit 1; hash manifest/dump/archive cũ giữ nguyên. Artifact `backup-target-guard.json`, `backup-target-refused.log`; đây là kiểm tra guard bổ sung ngoài tổng gate 404, không chạy lại build/test suite.

Lỗi setup công cụ ban đầu được giữ trong thư mục raw nhưng không tính làm bug sản phẩm: metadata JSON array trên PowerShell 5.1, fixture CRLF bị Python text mode chuyển dòng hai lần, gọi zero-CV với nhầm role copy. Đã chỉnh và kiểm lại bằng các artifact `*-final`. Wrapper Python in tail Unicode lỗi cp1252 sau khi frontend thất bại; exit và log gốc đã ghi đúng 2 FAIL, đã chỉnh stdout UTF-8, không biến lỗi test thành PASS.

`runtime-final.json` ghi UTC, branch/base HEAD, image backend, health 4 service, readiness, SHA256 source và danh sách thay đổi file so snapshot trước. `source-final.json` chụp lại hash sau khi hoàn thiện báo cáo/prompt; runtime snapshot trước đó giữ nguyên mốc thu bằng chứng. `runtime-backend.log` chứa DB outage/recovery thực. `backup-good-table-hashes.json` đối chiếu 34 bảng đúng điểm backup, không phải sau khi có dataset mới. Test boundary sử dụng file thật, không mock storage/database. Không có test bị skip để làm xanh.

## 6. Lệnh đã chạy

Tất cả tại root repo; env nằm ngoài Git. Tên/port/project dưới đây là môi trường đã chạy, không copy lên DB thật. Lệnh restore đòi target mới; không chạy lại bootstrap vào project đã có volume.

```powershell
mvn.cmd -f backend/pom.xml -B -Dtest=JwtAuthenticationFilterTest test
docker compose --env-file ../p6-01-retest-20261201/test.env -p matchajob-p6-test-acceptance-20261201 build backend
docker compose --env-file ../p6-01-retest-20261201/test.env -p matchajob-p6-test-acceptance-20261201 up -d --no-deps --wait --wait-timeout 300 backend
docker build --target build -t matchajob-p6-fixed-backend-tests backend
python ../p6-01-remediation-20261201/backend_checks.py
python scripts/test-cv-object-verifier.py
python ../p6-01-remediation-20261201/metadata_guards.py
python scripts/test-p6-failure-modes.py --env-file ../p6-01-retest-20261201/test.env --project-name matchajob-p6-test-acceptance-20261201 --output-directory ../p6-01-remediation-20261201 --base-url http://localhost:48284/api
python ../p6-01-remediation-20261201/restore_fixed.py
docker compose --env-file ../p6-01-retest-20261201/test.env -p matchajob-p6-test-acceptance-20261201 exec -T frontend npm test -- --maxWorkers=1 --no-file-parallelism --testTimeout=15000
docker compose --env-file ../p6-01-retest-20261201/restore.env -p matchajob-p6-restore-fixed-20261201 exec -T frontend npm test -- src/tests/auth-policy-401-403.test.jsx src/tests/role-candidate-register-prompt03.test.jsx --maxWorkers=1 --no-file-parallelism --testTimeout=15000
python scripts/test-p6-01.py --env-file ../p6-01-retest-20261201/test.env --project-name matchajob-p6-test-acceptance-20261201 --base-url http://localhost:48284/api --output ../p6-01-remediation-20261201/live.json
powershell -NoProfile -File scripts/smoke-demo.ps1 -EnvFile ../p6-01-retest-20261201/test.env -ProjectName matchajob-p6-test-acceptance-20261201
python ../p6-01-remediation-20261201/final_gate.py
git diff --check
```

Command wrappers `run_checks.py` lưu `COMMAND`, UTC, stdout/stderr gốc và `*-exit.json` chứa thời gian/exit. `backend_checks.py` chỉ chạy Maven verify với 10 class liên quan, test DB `matchajob_test`; credentials truyền qua environment, không ghi vào command log. Script fault gọi `backup-demo.ps1` ba lần ở output riêng; restore helper gọi `restore-demo.ps1` và so dữ liệu độc lập, không mock tool đang nghiệm thu. Log child chứa lệnh backup/restore hoặc tên project/output tương ứng.

## 7. File và tái sử dụng

File chỉnh trong lượt khắc phục: `JwtAuthenticationFilter.java`, `scripts/backup-demo.ps1`, `scripts/restore-demo.ps1`, `docs/DEPLOYMENT_RUNBOOK.md`, `docs/P6_01_VERIFICATION.md`, `.gitignore`. File thêm: `scripts/verify-cv-objects.ps1`, `scripts/verify-cv-objects.sh`, `scripts/test-cv-object-verifier.py`, prompt và báo cáo này. Regression JWT được thêm ở lượt chỉ kiểm thử trước, giữ nguyên rồi sửa cho xanh. Không sửa frontend, migration, Compose hay nghiệp vụ CV/Matching trong lượt khắc phục.

Tái sử dụng Dockerfiles/images frontend+AI, pgvector/PostgreSQL, volume layout, script backup/restore/smoke/CV, PDF/DOCX fixture, `test-p6-01.py`, `test-p6-failure-modes.py`, unit/IT hiện có và snapshot lỗi cũ. Backend được build lại và recreate thật, không chỉ tag image cũ. Helper chạy test/evidence nằm ngoài repo, không phải dependency runtime.

## 8. Bàn giao và việc tiếp theo

- **Có thể review riêng bản sửa F1/F2**: lỗi DB→401 và integrity backup/restore đã được kiểm chứng lại cả regression và runtime, không đổi API/schema. 192/192 checks ngoài frontend trong gate chính đạt.
- **Chưa ký bàn giao trọn P6/master plan**: full frontend còn 2 FAIL; seed/reset và clean-machine chưa đủ bằng chứng; DB gốc chưa cutover. Người dùng cần đọc đúng phạm vi local/test/copy, không coi nhãn ĐẠT của các nhóm trên là cả dự án đạt.
- Auth/Frontend tiếp nhận F5 với log, mock và bước tái hiện cụ thể; cần browser verification và sửa đúng gốc trước full gate mới. DevOps P6 owner phối hợp owner dataset để làm seed V8+/5 CV nhất quán; reviewer/thành viên khác thực hiện checklist máy sạch. Chủ DB duyệt maintenance/cutover riêng; không tự repair DB gốc.
- Deployment QA sau test giữ chạy tại `http://localhost:45178`, backend `http://localhost:48284/api`. Hai project restore mới đã dừng sau thu bằng chứng; **giữ nguyên volume**, không xóa DB/CV. Không thay đổi deployment bàn giao cũ port 45175 hay DB gốc port 8081.
- Bản sao báo cáo và ZIP evidence: `..\p6-01-remediation-20261201\BAO_CAO_KHAC_PHUC_P6_01.md`, `P6_01_KHAC_PHUC_BANG_CHUNG.zip`. ZIP chứa log/JSON/JUnit/test source/prompt và SHA256 manifest; loại env, private-runtime credentials/token, dumps và CV archives. Bản backup dữ liệu synthetic vẫn giữ riêng tại `backup-good` để người được phép kiểm lại.

Secret scan ZIP phát hiện key synthetic của env QA trùng literal fixture trong unit test có sẵn. Chỉ bản sao test source trong ZIP được che key và có `REDACTION_NOTES.json`; file repository và kết quả chạy không bị thay đổi. Manifest ZIP hash nội dung đã che; `source-final.json` hash bản repository gốc.

Đối chiếu nguồn task theo ảnh P6-01 người dùng cung cấp. Google Sheet chưa truy cập/xác nhận trực tiếp được; không cập nhật hay tuyên bố task trên Sheet đã hoàn thành. Báo cáo đã được đọc lại sau khi tổng hợp; BLOCKED/CHƯA XÁC MINH không đổi thành PASS. Không commit/push trong lượt này.
