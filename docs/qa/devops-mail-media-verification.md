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

## Final hardening PR #67 (12/12/2026)

Historical hardening baseline: `759f00f3ab232ccbc973c7de74d7a8ea7f2dd325`; six-file candidate `4f039837283013f962078fc8a7531ebf26c702b7` subsequently passed both [PR CI](https://github.com/vietkhang06/se347_smart_recruitment_platform/actions/runs/48942287823) and [push CI](https://github.com/vietkhang06/se347_smart_recruitment_platform/actions/runs/48942283738). These runs certify that historical candidate, not the RC remediation below.

| Finding | Resolution | Actual evidence / limit |
|---|---|---|
| Pre-V13 backup | Option A: pinned V12 tooling at `8d81b582f07b99e16fa2db0a760d63dfaf96b18c`; isolated source export, matching restore, coordinated image/DB/CV rollback in runbook | Synthetic full Flyway V12 backup/restore; one real PDF object; whole-table/schema/FK equality PASS |
| Format-2 preflight | Require successful Flyway V13+, media table and both project-labelled storage volumes before output/writer mutation; manifest records schema_version | Actual V12 without media table/volume rejected; V13 without media volume rejected; complete V13 backup/restore into new project PASS |
| Media binding | Ownership/purpose/role validation and row-lock transaction; replace rollback; existing Company RBAC remains authoritative | Contract complete; cross-module binding E2E NOT_RUN / implementation OUT_OF_SCOPE |
| URL resolution | Reuse configured backend API URL resolver, preserve deployment prefix, avoid /api/api, keep private CV separate | FE handoff documented; UI integration NOT_RUN / OUT_OF_SCOPE |
| Lightweight ops CI | Python 3.11 stdlib tests in compose-config job | Local 16/16 PASS, no service dependency; new regression tests fail against baseline tooling (RED) and pass against candidate (GREEN) |

Reproduce the synthetic upgrade in a new `matchajob-*-test` project using the pinned backup/restore commands in the runbook. Apply actual V1-V12 through Flyway target 12, insert a synthetic candidate/CV row and real PDF bytes, capture `Ops.fingerprint()`, restore V12 and compare fingerprints/CV SHA256. Migrate target 13 and validate; compare all pre-existing table contents excluding Flyway history. Refuse format 2 before migration and before provisioning media volume; then provision it, backup format 2 and restore into a separate empty project. Compare complete DB/schema/FK/reference and object hash/size before boot. Do not substitute a mock schema for this proof.

Commands on the isolated candidate: `python scripts/test-phase7-ops.py`; both Compose `config -q` variants above; `mvn -B verify` with a separate test DB and `GK_SMTP_LIVE=true` against dedicated local Mailpit; FE install/lint/tests/build and deterministic AI pytest as listed above. See the final candidate result table below for actual counts. Dump/env/raw test output remain private and are not committed.

Tier 1 (each PR): existing BE/FE/AI suites, Compose validation and lightweight ops tests. Tier 2 (manual/pre-acceptance): Docker build/boot, SMTP inbox/live HTTP, seed idempotency, recovery/fault injection and 10-minute restart stability. Heavy recovery is not added to every push.

This round proves synthetic V12/V13 storage recovery before application boot. Restored-stack HTTP login/download, full-stack build/HMR/readiness/seed/fault/stability rerun and the 12 binding/FE acceptance cases are **NOT_RUN** in this round unless separately recorded. Historical runtime figures above remain historical. No production-readiness, independent reviewer acceptance, real legacy-DB acceptance or durable-outbox claim is made. No Auth/Profile/Company/FE source or existing migration is changed.

### Candidate local regression results (12/12/2026, before RC remediation)

| Suite | Passed | Failed | Skipped | Status |
|---|---:|---:|---:|---|
| Ops (Python 3.11.9, stdlib) | 16 | 0 | 0 | PASS |
| BE unit / integration (`mvn -B verify`) | 488 / 235 | 0 | 0 | PASS |
| SMTP live / media / V12-V13 migration IT (included above) | 4 / 7 / 1 | 0 | 0 | PASS |
| FE Vitest | 258 (33 files) | 0 | 0 | PASS |
| FE explicit-source lint / build | 2 commands | 0 | 0 | PASS |
| AI deterministic pytest, Python 3.11 container | 98 | 0 | 0 | PASS (2 dependency warnings) |
| Demo / dev Compose config | 2 commands | 0 | 0 | PASS |
| Synthetic pinned V12 restore, V12-V13 preservation, format-2 V13 restore | 3 flows | 0 | 0 | PASS before boot |
| New candidate GitHub Actions | - | - | - | NOT_RUN (not pushed) |
| Full-stack boot/seed/fault/restart stability rerun, restored login/download | - | - | - | NOT_RUN |
| Cross-owner binding / FE URL E2E | - | - | - | NOT_RUN; owner implementation OUT_OF_SCOPE |

Environment corrections, without source changes: default FE lint initially found no files because the isolated export is under an ignored parent directory; rerun `npm run lint -- --no-ignore src vite.config.js` passed. Host AI pytest initially failed collection because FastAPI was absent. First container mount of only ai-worker omitted sibling contract fixtures (11 fixture-path failures); mounting the complete candidate repository read-only and running `python -m pytest -q -p no:cacheprovider tests` from ai-worker passed all 98. Container had no network, used installed dependencies and candidate source/fixtures, not its bundled app source. No mock replaced the live SMTP/PostgreSQL or synthetic restore proof. FE build retains the existing >500 kB chunk warning.

## RC remediation — 15/12/2026

Baseline: `4f039837283013f962078fc8a7531ebf26c702b7`, review của Zikenic ngày 14/12. Kết quả dưới đây thuộc bản sửa local trên baseline này, chưa commit/push; CI xanh của baseline không chứng nhận bản sửa. Không tự resolve review, approve hoặc merge.

| Review | Bản sửa / bằng chứng |
|---|---|
| Must Fix 1: migration tương lai | Pin target 13; probe V14 giả trong build output local, xóa sau kiểm thử để không xung đột migration tương lai của owner. RED khi lên 14, GREEN sau pin; không thêm/sửa migration thật. |
| Must Fix 2: transaction mail | `sendAfterCommit` bắt buộc actual transaction, fallback=false; listener tự bắt lỗi delivery và log loại lỗi. Unit guard + IT commit DB dù delivery lỗi; rollback không gửi. |
| Must Fix 3: media validation | Filename cần phần tên/extension; soft-delete trả 403; IOException/RuntimeException decoder trả 400, giữ MediaException đã có. Unit fault injection decoder và integration bytes thật. |
| Should Fix 4–5: heap/query | Default 4 MP thay 16 MP, test PNG nén vượt giới hạn; content controller dùng lại metadata đã query, không query lần hai. |
| Should Fix 6–7: smoke/mail config | Shell đọc serving mode có fallback dev, exit 0; validate SMTP_FROM và host khi bật mail; chỉ retry lỗi connection/socket, không retry auth/parse/recipient failure. |
| Should Fix 8–9: recovery/tests | Probe POST media/CV mới sau restore, download/readback SHA256; chuyển test mail không cần Mailpit sang unit chạy mặc định, thêm origin/config/retry guards. |
| Nits | V7 nhận --project-name; read_env dùng chung cho seed/live/recovery/stability, bỏ quote và reject assignment lỗi; chỉ register chấp nhận 409, GET/create không nuốt 404/409. Media ProblemDetail có type/timestamp/code. Ignore cá nhân chuyển sang git info/exclude local. |

Kiểm chứng riêng bằng synthetic transaction trên Spring 6.1.13: `@TransactionalEventListener(AFTER_COMMIT)` dispatch qua afterCompletion; RuntimeException của listener gốc được log và không thoát khỏi commit. Nhận định review về invokeAfterCommit không áp dụng trực tiếp cho listener này ở phiên bản đang dùng. Adapter vẫn bắt lỗi tường minh để hợp đồng không phụ thuộc chi tiết Spring. Probe này không dùng DB; IT thật riêng xác nhận account đã commit còn nguyên khi delivery lỗi. Mail vẫn đồng bộ và không có outbox; giới hạn trong contract không thay đổi thành cam kết async/durable delivery.

| Kiểm thử thực tế | Passed | Fail/error/skip cuối | Kết quả |
|---|---:|---:|---|
| Maven verify, PostgreSQL + Mailpit riêng | 501 unit + 235 integration | 0/0/0 | PASS |
| Trong integration: SMTP live / media / migration | 3 / 8 / 1 | 0/0/0 | PASS |
| FE Vitest / lint / build trong container | 258 test, 33 file / lint / build | 0 | PASS |
| AI deterministic, candidate mount read-only, network disabled | 98 | 0 | PASS, 2 warning dependency |
| Python 3.11 lightweight ops | 18 | 0 | PASS |
| Compose demo/dev config | 2 lệnh | 0 | PASS |
| Smoke demo static / dev trên container thật | 2 lượt | 0 | PASS trên PowerShell 5.1; serving mode unset trả dev/exit 0 |
| Seed hai lần / live HTTP | 2 lần / 59 ca | 0 | PASS |
| Seed với password trong dấu nháy ở env private | 1 lượt | 0 | PASS |
| Recovery vào project mới, gồm upload/readback media và CV | 27 | 0 | PASS |
| V7 reconciliation trên DB copy, project truyền tường minh | 6 | 0 | PASS |

Lệnh tái lập: `mvn -B verify` với SPRING_TEST_DATASOURCE_* và GK_SMTP_LIVE=true/GK_SMTP_PORT/GK_MAILPIT_HTTP trỏ fixture riêng; FE `npm ci`, `npm run lint`, `npm test -- --maxWorkers=2`, `npm run build`; AI `AI_PROVIDER=deterministic python -m pytest -q tests`; `python scripts/test-phase7-ops.py`; seed/live/recovery theo các CLI ở đầu tài liệu, dùng output/state/env private và project mới. V7: `python scripts/test-gk-v7-copy.py --project-name <qa-project> --env-file <private-env> --dump <synthetic-dump> --output <private-result>`.

Lượt RED được giữ local: guard transaction, media validation, config/retry/listener mail, V14 tương lai và seed 404/409. Lượt verify đầu phát hiện assertion test UTF-8 bị ghi sai encoding khi chuyển test offline; khôi phục nguyên văn baseline rồi verify lại đạt. Probe recovery đầu dùng nhầm id thay vì cv_version_id; đã sửa theo CvUploadResponse, chạy lại toàn bộ trên project restore mới đạt 27/27, không bỏ qua gate resume. Không coi các lượt lỗi đó là PASS.

Runtime dùng Maven artifact mới trên runtime base image hiện có; đã đối chiếu BOOT-INF/classes/resources trong container với artifact verify cuối, khớp hoàn toàn. FE build cho đúng backend port từng project; AI dùng dependencies image có sẵn và source candidate mount read-only. Không thay mock cho bằng chứng SMTP/DB/HTTP/recovery thật. Raw log, dump, env, image probe và prompt không đưa vào PR. Binding Profile/Company/FE liên owner, RC hợp nhất main mới, PowerShell 7.4 native preference và soak stability 600 giây chưa chạy trong vòng này; không tuyên bố production readiness hay nghiệm thu liên owner.


### QA recheck tr??c push ? 15/12/2026

?? t?o v? ?p d?ng prompt QA ri?ng, gi? local ngo?i Git. Gate y?u c?u ch?y l?i ops/Compose, full Maven verify v?i PostgreSQL v? Mailpit ri?ng, FE lint/test/build, AI deterministic, boot/smoke, seed hai l?n, live HTTP v? recovery v?o project m?i g?m upload/write/readback ?nh v? CV. Tr??c publish ??i chi?u source tree ?? test, checksum migration, secret/scope/diff-check v? gi? nguy?n workspace c?a owner kh?c. Ch? sau gate local m?i commit/push; k?t lu?n CI ph?i l?y t? SHA m?i, kh?ng d?ng run c?a 4f039837. Comment QA tr?n PR ghi SHA/run links/k?t qu? cu?i v? nh?ng ph?n NOT_RUN; kh?ng t? approve ho?c merge.
