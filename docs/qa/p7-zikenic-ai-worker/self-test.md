# P7 AI Worker self-test — Khải Vạn (Zikenic)

**Scope:** P7-06 normalization, P7-08 provider/vector integrity and ranking policy, P7-27 extraction, scoring and evaluation. Base: `origin/main` at `3b468a8`. The draft PR points to the reviewed implementation head. Live evidence is from the isolated `matchajob-p7-zikenic` Docker Compose project (Python 3.11 worker, Spring Boot, pgvector and Vite, all on the local machine), not shared RC. All input data was synthetic.

## Cases

| Case | Expected | Actual / evidence | Status |
| --- | --- | --- | --- |
| KV-01 | VI/EN negation removes only the skills in its scope; positive evidence in another clause wins. | Covered by [normalizer tests](../../../ai-worker/tests/test_normalizer.py); a stale client skill list cannot reintroduce an exclusively negated skill ([scorer tests](../../../ai-worker/tests/test_baseline_matching.py)). | PASS (automated) |
| KV-02 | `4+` → `4`; explicit zero → `0`; no duration or calendar-only text → `null`. | Bilingual plus/negative/calendar cases and versioned normalization in [normalizer tests](../../../ai-worker/tests/test_normalizer.py). | PASS (automated) |
| KV-03 | EN and VI text-layer PDF and DOCX parse; corrupt and empty inputs fail cleanly. | Four language/format positives and the empty/corrupt combinations in [CV API tests](../../../ai-worker/tests/test_cv.py). Scanned PDFs without a text layer are rejected; no OCR. Real DOCX extracted in [TC-L02](live-http/summary.json). | PASS (automated; local live DOCX) |
| KV-04 | No-key and upstream failure obey fallback settings. Unknown provider fails explicitly; scoring fallback does not imply embedding fallback. | [OpenAI cases](../../../ai-worker/tests/test_openai_provider.py) and [provenance cases](../../../ai-worker/tests/test_embedding_provenance.py); provider responses were simulated. No credential-backed call was made. | PASS (automated); live OpenAI **SKIPPED / CHƯA CHẠY** |
| KV-05 | Reject invalid/duplicate/missing indices, wrong count/dimension, non-finite values and wrong model/space; reorder valid vectors by index. | [Worker cases](../../../ai-worker/tests/test_openai_provider.py) and [backend compatibility cases](../../../backend/src/test/java/com/matchajob/matching/repository/EmbeddingProvenanceTest.java); deterministic and external spaces cannot mix. | PASS (automated) |
| KV-06 | Zero matched JD skills → no tenure credit; one match gets credit only if the duration is linked to that skill. Distinguish missing, explicit zero and unrelated evidence. | [Actual assertions](#kv-06--tenure-gating-assertions): unrelated, zero matches, and one unscoped match each credited 0 years and scored 0 for experience. | PASS (automated) |
| KV-07 | Canonical mixed ranking: real, synthetic adjusted by rule score, legacy/rule/fallback, zero, null and deterministic ties. | [Policy](../../contracts/ranking-policy-v1.md), [expected-order fixture](../../contracts/fixtures/ranking-policy-expected.json) and [comparator tests](../../../backend/src/test/java/com/matchajob/application/service/RankingPolicyComparatorTest.java). Synthetic 80/rule 100 compares on 100; null is last and measured zero is valid. | PASS (automated); pending rollout approval |
| KV-08 | Threshold selection uses pilot only; report precision, recall, F1, NDCG and repeatability for 30 rounds. | [Evaluation artifact](../../../evaluation/results/p7_matching_eval_local.json) and table below. All four split/profile runs were stable with zero reversals. | PASS (offline) |
| KV-09 | Run a separate human-reviewed holdout and close label disagreements. | [15-pair synthetic holdout](../../../evaluation/datasets/synthetic_holdout_cv_jd_eval_dataset.json) ran without retuning; it has no independent reviewer. Two unresolved pilot labels are excluded from classification only. | SKIP independent review |
| KV-10 | Measure worker latency for 1/10/50 CVs and separate real queue and Backend latency. | Worker: 50 measured samples per size/mode after 5 warmups. Queue/Backend: 90/90 jobs in the singleton and 10/50 CV workloads completed on attempt 1; [p50/p95 and per-application IDs](#live-trace-and-latency) below. | PASS (local) |
| KV-11 | Trace the same application, CV, queue job and persisted match with separate versions and embedding/scoring provenance. | [Pending API](live-http/initial-get.json), [completed API](live-http/completed.json), [read-only DB](live-http/db-result.json), [worker log](live-http/worker-access.txt) and a separate [recorded browser → worker → DB → UI trace](fixture-replay/video-trace.json). Exact API/DB breakdown equality and same application/CV IDs verified. Worker lines correlate by time only. | PASS (local live) |
| KV-12 | Make the change and full evidence reviewable; confirm release scope and rollback without rewriting historical rows. | [Cutover in policy](../../contracts/ranking-policy-v1.md#p7-cutover-decision-pending-owner-review). Separate v1.1 artifact, v1.0 files preserved. No bulk rescore or shared RC deployment in this run. | PASS implementation / SKIP approval & RC |
| VK-05 | Same application and backend rank/score provenance in list, details and podium. | Edge showed rank 1 / score 80 in [list](browser/ranking-list.png) and [podium](browser/ranking-podium.png). Both actions opened the same [modal](browser/matching-modal.png), with separate rule and synthetic SHA-256 badges. See the [browser API](browser/live-browser-api.json) and [read-only DB trace](browser/live-browser-db.json). | PASS (local browser) / SKIP shared RC |
| DH-11 | Verify canonical mixed ordering/legacy compatibility and get Backend owner confirmation of cutover. | Comparator and pgvector checks cover order/compatibility; user-facing cross-owner sign-off remains outstanding. | PASS local / SKIP owner approval |
| Supplemental fixture evidence | `legacy100`, `synthetic80`, `mixed`, `unknown`, `tie` have the same canonical order in the API and UI, based on exact persisted inputs. | [Eight-row replay](fixture-replay/ranking-fixtures.json) checked all five scenarios, three API pages, all list-to-modal joins, and the podium in local Edge. Controlled historical/mixed rows were seeded; the worker did not produce their scores or assign canonical ranks. | PASS (controlled DB → API → UI); worker rank N/A |
| Supplemental video evidence | Record the actual candidate upload and application through worker, DB and ranking UI. | [Recorded run trace](fixture-replay/video-trace.json), [worker access log](fixture-replay/video-worker-access.txt) and [modal capture](fixture-replay/video-live-modal.png). The separate WebM is supplied with the QA handoff; its hash and size are in the trace. | PASS (local recording); no waiver needed |

Automated and offline rows have no live application, match-result, or worker request IDs by design. The linked HTTP, DB, browser and fixture records carry the IDs available for each live row; worker access logs do not emit an application-correlatable request ID. A missing ID is not evidence of a live worker trace.

## KV-07 / VK-05 / DH-11 — Five ranking scenarios

The isolated replay used one mixed job (`a5f56016-7ace-4ec2-acfd-616e604d3071`). The fixture maps eight actual application IDs to persisted result IDs (or an intentional missing result) and to the same BE and UI ranking. The final list and podium agree on comparable score; detail retains the raw persisted match. The standalone worker does not read persisted history or rank these rows: a worker-side identical mixed ranking is not applicable. No external embeddings were generated for the controlled external-metadata row.

| Fixture | Expected | Actual in [local replay](fixture-replay/ranking-fixtures.json#L668-L715) |
| --- | --- | --- |
| `legacy100` | Legacy raw 100 compares at 100 without external promotion. | PASS: #3, 100, legacy tier. |
| `synthetic80` | Raw 80 / rule 100 compares at 100; detail still shows raw 80. | PASS after FE fix: #2, list and podium 100%, modal 80/100. |
| `mixed` | External-labelled fixture 100 → synthetic comparable 100 → legacy 100 → legacy 85. | PASS: #1–#4 in API and UI, exact DB inputs retained. |
| `unknown` | Measured zero outranks missing score; zero is not unknown. | PASS: #7 = 0%, #8 = —; missing row has no match-result ID. |
| `tie` | Earlier application precedes later application; UUID ASC is the stable final key. | PASS: #5 then #6 by application time; [comparator unit checks](../../../backend/src/test/java/com/matchajob/application/service/RankingPolicyComparatorTest.java) cover the final key. |

## KV-06 — Tenure gating assertions

The [parameterized scorer test](../../../ai-worker/tests/test_baseline_matching.py#L327-L346) requires Java and PostgreSQL plus four years of experience. Each row below is an asserted actual, not an inferred employment history. The worker uses 60% skills / 40% experience when both criteria apply; unknown experience does not manufacture a score or reweight skills to 100%.

| CV evidence | Matched JD skills / skills score | Reported → credited years | Experience score | Overall rule score |
| --- | --- | --- | ---: | ---: |
| 8 years in retail; lists Java and PostgreSQL separately | both / 100 | 8 → 0 (unrelated scope) | 0 | 60 |
| 8 years in Python; explicitly no Java; stale CV snapshot lists Java | none / 0 | 8 → 0 | 0 | 0 |
| 8 unscoped years; lists Java only | one / 50 | 8 → 0 (one match does not unlock unscoped tenure) | 0 | 30 |
| `4+ năm kinh nghiệm với Java; chưa dùng PostgreSQL`; stale snapshot lists PostgreSQL | one / 50 | 4 → 4 (linked to Java) | 100 | 70 |
| 8 years in Python and 2 years with Java | one / 50 | 8 → 2 (only the linked duration) | 50 | 50 |
| Java and PostgreSQL; explicitly 0 years | both / 100 | 0 → 0 | 0 | 60 |
| Java and PostgreSQL; graduated in 2022, no duration | both / 100 | absent → null | null | 60 |

The [two-match unscoped case](../../../ai-worker/tests/test_baseline_matching.py#L58-L84) asserts skills 50, experience 50 and overall 50 for 2 reported unscoped years against 4 required years with 2 of 4 skills. The [experience-only JD case](../../../ai-worker/tests/test_baseline_matching.py#L171-L202) asserts skills null and overall 100 for 3 of 3 years, versus overall 0 for explicit zero. The [skills-only JD case](../../../ai-worker/tests/test_baseline_matching.py#L271-L289) asserts experience null and overall 100 even though 3 years are reported. The [unknown-duration case](../../../ai-worker/tests/test_baseline_matching.py#L205-L225) also checks that `candidate_experience_years` is absent and the explanation says experience could not be verified. Targeted retest: **61 passed** (scorer, normalizer, and P7 evaluation tests; command below).

## Evaluation

See [method and commands](../../../evaluation/README.md), [offline results](../../../evaluation/results/p7_matching_eval_local.json) and the [frozen v1.0 snapshot](../../../evaluation/results/expected_benchmark_snapshot.json). A score at or above the cutoff predicts shortlist eligibility. Selection maximizes pilot F1, then pilot recall, then prefers the higher threshold. All 18 pilot pairs contribute to ranking, but only 16 have shortlist labels. The two unresolved labels are [pair-009](../../../evaluation/datasets/pilot_cv_jd_eval_dataset.json#L134-L144), backend-only Java with no React/frontend experience, and [pair-010](../../../evaluation/datasets/pilot_cv_jd_eval_dataset.json#L147-L157), React frontend-only with no Java experience. Both are grade 2 for the fullstack JD and remain `shortlist_eligible: null` pending recruiter review; neither counts as a classification negative.

| Pilot cutoff | Rule-only P / R / F1 | Offline SHA-256 60/40 hybrid P / R / F1 |
| ---: | --- | --- |
| 50 | 0.8571 / 1.0000 / 0.9231 | **0.8571 / 1.0000 / 0.9231** |
| 60 | **1.0000 / 1.0000 / 1.0000** | 1.0000 / 0.8333 / 0.9091 |
| 65 | 1.0000 / 0.8333 / 0.9091 | 1.0000 / 0.8333 / 0.9091 |
| 70 | 1.0000 / 0.8333 / 0.9091 | 1.0000 / 0.6667 / 0.8000 |
| 75 | 1.0000 / 0.6667 / 0.8000 | 1.0000 / 0.3333 / 0.5000 |
| 80 | 1.0000 / 0.6667 / 0.8000 | 1.0000 / 0.1667 / 0.2857 |
| 85 | 1.0000 / 0.5000 / 0.6667 | 0.0000 / 0.0000 / 0.0000 |

Bold entries are the pilot selections, applied unchanged to the 15-pair synthetic holdout below. NDCG@3 averages ties. The runner also reports the configured review/shortlist cutoffs (50/70); neither production setting changed. Offline SHA-256 does not measure real semantic quality.

| Profile | Pilot cutoff | Pilot P / R / F1 | Synthetic holdout P / R / F1 | Pilot → holdout tie-aware NDCG@3 |
| --- | ---: | --- | --- | --- |
| Rule only | 60 | 1.0000 / 1.0000 / 1.0000 | .7500 / 1.0000 / .8571 | 1.0000 → .9294 |
| Offline SHA-256 60/40 hybrid | 50 | .8571 / 1.0000 / .9231 | .6667 / 1.0000 / .8000 | 1.0000 → .9294 |

At the configured shortlist cutoff of 70, synthetic-holdout F1 is .9231 rule and 1.0000 hybrid. Pilot pooled pairwise accuracy is .9524 rule and .9762 hybrid. On the synthetic holdout the v1.0 → v1.1 pairwise accuracy moved .8667 → .9333 rule and .8500 → .9167 hybrid; tie-aware NDCG@3 moved .8758 → .9294 for both. The run does not resolve independent labeling or justify production threshold changes.

### Holdout retest (PowerShell, repository root)

```powershell
$env:PYTHONPATH = 'ai-worker'
$env:AI_PROVIDER = 'deterministic'
uv run --python 3.12 --with-requirements ai-worker/requirements.txt python -m pytest -p no:cacheprovider -q ai-worker/tests/test_baseline_matching.py ai-worker/tests/test_normalizer.py evaluation/test_p7_matching_eval.py
$out = Join-Path $env:TEMP 'p7_matching_eval_qadoc_retest.json'
uv run --python 3.12 --with-requirements ai-worker/requirements.txt python evaluation/run_p7_matching_eval.py --rounds 30 --output $out
Get-FileHash -Algorithm SHA256 -LiteralPath @($out, 'evaluation/results/p7_matching_eval_local.json')
```

The targeted suite passed **61/61** and the 30-round retest matched the published JSON byte-for-byte in this environment (SHA-256 `775540dff49dc04b040c431e5f203b07bb5a3da75dcc56bf898e006e2bc1f34b`). For independent review, freeze the reviewed labels in a separate holdout version, preserve the historical pilot and original holdout, and run the same harness against the reviewed copy without selecting thresholds from it. The CLI above uses the bundled pilot and holdout. Once a separate reviewed file exists, set the two paths below and call the [runner's `run_evaluation` function](../../../evaluation/run_p7_matching_eval.py#L113-L144) with that reviewed copy; the default pilot remains unchanged.

```powershell
$env:P7_REVIEWED_HOLDOUT = 'path/to/reviewed-holdout.json'
$env:P7_REVIEWED_REPORT = Join-Path $env:TEMP 'p7_matching_eval_reviewed.json'
@'
import json, os
from pathlib import Path
from evaluation.run_p7_matching_eval import run_evaluation
report = run_evaluation(rounds=30, holdout_path=Path(os.environ['P7_REVIEWED_HOLDOUT']))
Path(os.environ['P7_REVIEWED_REPORT']).write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
'@ | uv run --python 3.12 --with-requirements ai-worker/requirements.txt python -
```

Record the new dataset checksum, label disagreements/resolutions, and results. The reviewed-file command was not run: no independently reviewed holdout was available, and the synthetic retest is not reviewer sign-off.

## Live trace and latency

Recorded E2E: Edge submitted a real synthetic PDF and application. The [joined trace](fixture-replay/video-trace.json) identifies job `65204257-db99-4a19-b50a-dea0e0c20bd8`, application `8119ecc7-d1d8-4b05-b427-6aeacdd4c68e`, CV version `20421279-823f-4650-8ecc-5d6850f58352`, processing job `e645416c-12a1-4f52-8769-e689c1fe0a0b`, and match result `d21a227b-3eef-436d-8ffb-c826d3d49ebe`. The final match API, exact read-only DB row, and browser modal joined by application/CV IDs. Raw persisted score = 80, comparable ranking score = 100, rank = 1. Worker logs support extraction/scoring via timestamps only; they do not expose a request ID. This genuine worker run is separate from the controlled historical/mixed fixtures.

[HTTP summary](live-http/summary.json): TC-L01–09 passed; TC-L10 was skipped for the standard stack and TC-L11 was out of scope for the happy phase. API and DB: application `7cc5e02e-78e6-419d-aa36-3fddb5ab4888`, job `5addfdff-f34b-4777-94b7-7839b8e01049`, CV version `f588be44-d0f3-4e63-b657-1357a908fd94`, processing job `c4391f5e-3cf5-4ebf-b3d8-8d131154443d`, match result `f2e30138-13f9-4c50-a32d-cb84f4f6c627`. The row completed on attempt 1 with raw hybrid 68, rule 80, `baseline-rule-v1.1.0` / `normalizer-v1.1.0`, and two compatible `deterministic-sha256-1536d-v1` embeddings. Both scoring and embedding fallback flags are `false`; neither denotes live OpenAI in this deterministic setup.

[Final-build overlay](live-overlay/summary.json): TC-L01–11 all passed. [TC-L10](live-overlay/cv-not-ready.json) kept the queued CV unscored. With the worker deliberately unreachable, TC-L11 recorded [attempt 1](live-overlay/failure-attempt-1.json), [attempt 2](live-overlay/failure-attempt-2.json), then [terminal failure at attempt 3](live-overlay/failure-final.json), with no score and an idempotent repeat POST. The runner [restored the healthy backend](live-overlay/runner-status.json). The earlier HTTP trace remains useful for its exact DB join.

Browser/DB join: application `6409f830-721a-439a-96e3-5129b63ee612`, job `b22c2b76-8d37-417c-ad91-be0bae99919a`, CV version `58347981-e9e9-4307-98a3-e66d40ade1f5`, processing job `35d2d272-95d6-4d4c-8b2b-5d6938840f7a`, match result `62ee6da2-e68c-4514-b54d-3a3152493c39`. The match-result ID exists in the DB, not the API DTO. Both browser and HTTP traces used the preliminary v1.1 image, before the final comma/explicit-zero normalization fix; these fixtures do not exercise those inputs. The queue benchmark used the final v1.1 image.

Worker `/api/v1/match/rank`, p50 / p95 / p99 in ms (one request at a time, 50 validated samples after 5 warmups per mode and batch size). The [timer](../../../ai-worker/benchmarks/benchmark_rank_latency.py#L116-L140) starts at the client POST with a prepared payload and stops on response return: JSON encoding, request processing, and response serialization/transfer are included; payload construction and response validation are excluded. ASGI runs in-process with no network; HTTP uses a separate loopback worker. Both time rule-only ranking of synthetic CV text, not document extraction, external embedding calls, queue, storage, or the canonical backend ranking endpoint.

| CVs | [In-process ASGI](../../../evaluation/results/p7_rank_latency_asgi.json) | [Standalone loopback HTTP](../../../evaluation/results/p7_rank_latency_worker_http.json) |
| ---: | --- | --- |
| 1 | 1.99 / 2.34 / 2.58 | 1.94 / 2.57 / 2.67 |
| 10 | 12.08 / 13.64 / 14.09 | 12.29 / 14.82 / 15.03 |
| 50 | 51.69 / 59.81 / 83.31 | 49.94 / 65.85 / 84.32 |

[Live queue run `8c6f61418b4d`](../../../evaluation/results/p7_matching_queue_local.json): 30 sequential single-application jobs at client concurrency 1, no failures or retries. Each completed API result was joined to its processing row by application ID and processing job ID. Quantiles are nearest-rank; these are local measurements, not throughput or production SLOs.

| Stage / measurement boundary | p50 ms | p95 ms |
| --- | ---: | ---: |
| Enqueue → claim: DB `started_at − created_at` | 2533.63 | 2685.73 |
| Claim → persistence: DB `completed_at − started_at` (workers and persistence included) | 21.05 | 29.61 |
| Enqueue → persistence: DB `completed_at − created_at` | 2552.52 | 2708.06 |
| Client start of `POST /v1/applications` → first `COMPLETED` matching GET (HTTP and 250 ms polling lag included) | 2694.61 | 2954.97 |

The workload follow-up separates three other boundaries for 1/10/50 CVs: **Backend POST** is the loopback request/response before matching completes; **queue** is DB enqueue to claim; **processing** is DB claim to persisted completion, including worker calls. There is no Backend batch endpoint in this flow; each CV has an individual application. For 10 and 50 CVs we pre-uploaded distinct synthetic CV versions, submitted all applications without waiting for matching, and then observed the single scheduler drain them. For 1 CV we measured repeated singleton submissions. Quantiles below are across individual applications within each workload, not across repeated bursts. In particular, with 10 observations nearest-rank p95 is the maximum. Scheduler delay and the position in the burst dominate the queue figures; these are not production capacity or SLO measurements.

| Workload | Samples | Backend submit HTTP p50 / p95 ms | DB queue wait p50 / p95 ms | Claim → persistence p50 / p95 ms | POST → completed GET p50 / p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| [1 CV at a time](../../../evaluation/results/p7_queue_workload_1.json) | 30 | 52.46 / 57.58 | 2498.84 / 2621.42 | 16.95 / 22.92 | 2635.53 / 2907.88 |
| [10 distinct CV versions](../../../evaluation/results/p7_queue_workload_10.json) | 10 | 58.53 / 62.75 | 14591.20 / 29430.92 | 22.84 / 27.46 | 14713.90 / 29578.95 |
| [50 distinct CV versions](../../../evaluation/results/p7_queue_workload_50.json) | 50 | 53.63 / 58.76 | 72427.89 / 140656.06 | 16.74 / 22.38 | 72818.62 / 140736.80 |

All 90 jobs completed on their first attempt. Raw artifacts contain exact application, CV version and processing IDs, DB timestamps and validated worker provenance. [Reproduction commands](../../../evaluation/README.md#p7-follow-up-queue-workload-reproduction).

Automated suites: 172 Python tests (worker and evaluation), 60 targeted Backend tests, and the full 269-test Frontend suite passed after the comparable-score fix. Frontend lint reported no errors and the production build passed. The 61-test targeted retest above is separate, not additive coverage.

## Cutover and version limits

- `normalizer-v1.1.0` and `baseline-rule-v1.1.0` apply to new processing and explicit reprocessing only. Keep the [v1.0 baseline snapshot](../../../evaluation/results/expected_benchmark_snapshot.json) unchanged; use the separate [v1.1 snapshot](../../../evaluation/results/expected_benchmark_snapshot_v1_1.json) for current-code regressions. Trace evidence distinguishes the preliminary and final v1.1 images above; version strings alone do not identify an image build.
- This is a read-time ranking policy: mixed-row order can change without changing stored `overallScore` or metadata. Do not bulk rescore historical rows, change configured thresholds, or elevate unknown legacy vectors to verified real hybrid. Re-embed explicitly before trusting old records without compatible model/space provenance; for an approved replay record old and new result/job IDs and provenance separately.
- [Rollback and cutover](../../contracts/ranking-policy-v1.md#p7-cutover-decision-pending-owner-review) are proposals, not executed RC actions: restore the prior Worker/Backend builds if rollback is needed and preserve already-persisted versioned results. Approval and shared-RC replay remain pending. **Live OpenAI: SKIPPED / CHƯA CHẠY.** Mocked contract tests and deterministic live local runs do not establish credential-backed provider behavior or semantic quality.

## Handoff and remaining checks

- **Đại Hưng:** confirm comparable-score order and treatment of historical rows, review persisted metadata and rollback/reprocess scope. No implicit bulk rescore.
- **Việt Khang / Bảo Khanh:** replay list, modal and podium with fresh application IDs on the shared RC; use backend rank and `rankingScore`, not client-side `overallScore` sorting. Check the existing UI’s “Dự phòng” wording for synthetic hybrid: it identifies synthetic SHA-256, but the recorded run configured that provider directly and both backend fallback flags are `false`.
- **Independent reviewer:** resolve `pair-009` and `pair-010` and validate an independent holdout before making a quality claim or changing thresholds. Live OpenAI and shared RC are unverified.
- **Khải Vạn:** owner sign-off remains pending. Keep PR #68 in Draft and do not flip the task from `FALSE` to `TRUE` until independent labels, cutover approval, and shared-RC replay are confirmed.
