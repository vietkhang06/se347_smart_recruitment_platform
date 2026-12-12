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

Baseline reviewed: `759f00f3ab232ccbc973c7de74d7a8ea7f2dd325`. Candidate is the six-file hardening change based on that SHA; obtain its exact commit from the local candidate branch / PR checks after publication. CI of the baseline does **not** certify this candidate. Candidate CI: **NOT_RUN until pushed**.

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

### Candidate local regression results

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
