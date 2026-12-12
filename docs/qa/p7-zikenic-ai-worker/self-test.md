# P7 AI Worker self-test — Khải Vạn (Zikenic)

**Scope:** P7-06 normalization, P7-08 provider/vector integrity and ranking policy, P7-27 extraction, scoring and evaluation. Base: `origin/main` at `3b468a8`. The draft PR points to the reviewed implementation head. Live evidence is from the isolated `matchajob-p7-zikenic` Docker Compose project (Python 3.11 worker, Spring Boot, pgvector and Vite, all on the local machine), not shared RC. All input data was synthetic.

## Cases

| Case | Expected | Actual / evidence | Status |
| --- | --- | --- | --- |
| KV-01 | VI/EN negation removes only the skills in its scope; positive evidence in another clause wins. | Covered by [normalizer tests](../../../ai-worker/tests/test_normalizer.py); a stale client skill list cannot reintroduce an exclusively negated skill ([scorer tests](../../../ai-worker/tests/test_baseline_matching.py)). | PASS (automated) |
| KV-02 | `4+` → `4`; explicit zero → `0`; no duration or calendar-only text → `null`. | Bilingual plus/negative/calendar cases and versioned normalization in [normalizer tests](../../../ai-worker/tests/test_normalizer.py). | PASS (automated) |
| KV-03 | EN and VI text-layer PDF and DOCX parse; corrupt and empty inputs fail cleanly. | Four language/format positives and the empty/corrupt combinations in [CV API tests](../../../ai-worker/tests/test_cv.py). Scanned PDFs without a text layer are rejected; no OCR. Real DOCX extracted in [TC-L02](live-http/summary.json). | PASS (automated; local live DOCX) |
| KV-04 | No-key and upstream failure obey fallback settings. Unknown provider fails explicitly; scoring fallback does not imply embedding fallback. | [OpenAI cases](../../../ai-worker/tests/test_openai_provider.py) and [provenance cases](../../../ai-worker/tests/test_embedding_provenance.py); remote calls simulated, not credential-backed. | PASS (automated); SKIP live OpenAI |
| KV-05 | Reject invalid/duplicate/missing indices, wrong count/dimension, non-finite values and wrong model/space; reorder valid vectors by index. | [Worker cases](../../../ai-worker/tests/test_openai_provider.py) and [backend compatibility cases](../../../backend/src/test/java/com/matchajob/matching/repository/EmbeddingProvenanceTest.java); deterministic and external spaces cannot mix. | PASS (automated) |
| KV-06 | Zero matched JD skills → no tenure credit; one match gets credit only if the duration is linked to that skill. Distinguish missing, explicit zero and unrelated evidence. | [Scorer tests](../../../ai-worker/tests/test_baseline_matching.py) cover unrelated tenure, one matched skill with/without linked evidence and stale skill lists. | PASS (automated) |
| KV-07 | Canonical mixed ranking: real, synthetic adjusted by rule score, legacy/rule/fallback, zero, null and deterministic ties. | [Policy](../../contracts/ranking-policy-v1.md), [expected-order fixture](../../contracts/fixtures/ranking-policy-expected.json) and [comparator tests](../../../backend/src/test/java/com/matchajob/application/service/RankingPolicyComparatorTest.java). Synthetic 80/rule 100 compares on 100; null is last and measured zero is valid. | PASS (automated); pending rollout approval |
| KV-08 | Threshold selection uses pilot only; report precision, recall, F1, NDCG and repeatability for 30 rounds. | [Evaluation artifact](../../../evaluation/results/p7_matching_eval_local.json) and table below. All four split/profile runs were stable with zero reversals. | PASS (offline) |
| KV-09 | Run a separate human-reviewed holdout and close label disagreements. | [15-pair synthetic holdout](../../../evaluation/datasets/synthetic_holdout_cv_jd_eval_dataset.json) ran without retuning; it has no independent reviewer. Two unresolved pilot labels are excluded from classification only. | SKIP independent review |
| KV-10 | Measure worker latency for 1/10/50 CVs and real queue/Backend latency; separate the components. | 50 measured worker samples per size/mode, after 5 warmups; 30/30 real queue jobs completed, each on attempt 1. See latency below. | PASS (local) |
| KV-11 | Trace the same application, CV, queue job and persisted match with separate versions and embedding/scoring provenance. | [Pending API](live-http/initial-get.json), [completed API](live-http/completed.json), [read-only DB](live-http/db-result.json), [worker log](live-http/worker-access.txt). Exact breakdown equality and same IDs verified. Worker lines correlate by time; they do not include an application or worker request ID. | PASS (local live) |
| KV-12 | Make the change and full evidence reviewable; confirm release scope and rollback without rewriting historical rows. | [Cutover in policy](../../contracts/ranking-policy-v1.md#p7-cutover-decision-pending-owner-review). Separate v1.1 artifact, v1.0 files preserved. No bulk rescore or shared RC deployment in this run. | PASS implementation / SKIP approval & RC |
| VK-05 | Same application and backend rank/score provenance in list, details and podium. | Edge showed rank 1 / score 80 in [list](browser/ranking-list.png) and [podium](browser/ranking-podium.png). Both actions opened the same [modal](browser/matching-modal.png), with separate rule and synthetic SHA-256 badges. See the [browser API](browser/live-browser-api.json) and [read-only DB trace](browser/live-browser-db.json). | PASS (local browser) / SKIP shared RC |
| DH-11 | Verify canonical mixed ordering/legacy compatibility and get Backend owner confirmation of cutover. | Comparator and pgvector checks cover order/compatibility; user-facing cross-owner sign-off remains outstanding. | PASS local / SKIP owner approval |

## Evaluation

See [method and commands](../../../evaluation/README.md), [offline results](../../../evaluation/results/p7_matching_eval_local.json) and the [frozen v1.0 snapshot](../../../evaluation/results/expected_benchmark_snapshot.json). Values are for the pilot-selected cutoff, applied unchanged to the holdout. NDCG@3 averages ties; do not treat the offline SHA-256 score as real semantic quality or use synthetic holdout results to retune production.

| Profile | Pilot cutoff | Pilot P / R / F1 | Synthetic holdout P / R / F1 | Pilot → holdout tie-aware NDCG@3 |
| --- | ---: | --- | --- | --- |
| Rule only | 60 | 1.0000 / 1.0000 / 1.0000 | .7500 / 1.0000 / .8571 | 1.0000 → .9294 |
| Offline SHA-256 60/40 hybrid | 50 | .8571 / 1.0000 / .9231 | .6667 / 1.0000 / .8000 | 1.0000 → .9294 |

At the configured shortlist cutoff of 70, synthetic-holdout F1 is .9231 rule and 1.0000 hybrid. Pilot pooled pairwise accuracy is .9524 rule and .9762 hybrid. On the synthetic holdout the v1.0 → v1.1 pairwise accuracy moved .8667 → .9333 rule and .8500 → .9167 hybrid; tie-aware NDCG@3 moved .8758 → .9294 for both. The run does not resolve independent labeling or justify production threshold changes.

## Live trace and latency

[HTTP summary](live-http/summary.json): TC-L01–09 passed; TC-L10 was skipped for the standard stack and TC-L11 was out of scope for the happy phase. API and DB: application `7cc5e02e-78e6-419d-aa36-3fddb5ab4888`, job `5addfdff-f34b-4777-94b7-7839b8e01049`, CV version `f588be44-d0f3-4e63-b657-1357a908fd94`, processing job `c4391f5e-3cf5-4ebf-b3d8-8d131154443d`, match result `f2e30138-13f9-4c50-a32d-cb84f4f6c627`. The row completed on attempt 1 with raw hybrid 68, rule 80, `baseline-rule-v1.1.0` / `normalizer-v1.1.0`, and two compatible `deterministic-sha256-1536d-v1` embeddings. Both scoring and embedding fallback flags are `false`; neither denotes live OpenAI in this deterministic setup.

[Final-build overlay](live-overlay/summary.json): TC-L01–11 all passed. [TC-L10](live-overlay/cv-not-ready.json) kept the queued CV unscored. With the worker deliberately unreachable, TC-L11 recorded [attempt 1](live-overlay/failure-attempt-1.json), [attempt 2](live-overlay/failure-attempt-2.json), then [terminal failure at attempt 3](live-overlay/failure-final.json), with no score and an idempotent repeat POST. The runner [restored the healthy backend](live-overlay/runner-status.json). The earlier HTTP trace remains useful for its exact DB join.

Browser/DB join: application `6409f830-721a-439a-96e3-5129b63ee612`, job `b22c2b76-8d37-417c-ad91-be0bae99919a`, CV version `58347981-e9e9-4307-98a3-e66d40ade1f5`, processing job `35d2d272-95d6-4d4c-8b2b-5d6938840f7a`, match result `62ee6da2-e68c-4514-b54d-3a3152493c39`. The match-result ID exists in the DB, not the API DTO. Both browser and HTTP traces used the preliminary v1.1 image, before the final comma/explicit-zero normalization fix; these fixtures do not exercise those inputs. The queue benchmark used the final v1.1 image.

Worker `/api/v1/match/rank`, p50 / p95 / p99 in ms (50 validated samples after 5 warmups for each mode and batch size). The standalone worker endpoint is rule-only; it is not the canonical application ranking.

| CVs | [In-process ASGI](../../../evaluation/results/p7_rank_latency_asgi.json) | [Standalone loopback HTTP](../../../evaluation/results/p7_rank_latency_worker_http.json) |
| ---: | --- | --- |
| 1 | 1.99 / 2.34 / 2.58 | 1.94 / 2.57 / 2.67 |
| 10 | 12.08 / 13.64 / 14.09 | 12.29 / 14.82 / 15.03 |
| 50 | 51.69 / 59.81 / 83.31 | 49.94 / 65.85 / 84.32 |

[Live queue run `8c6f61418b4d`](../../../evaluation/results/p7_matching_queue_local.json): 30 sequential jobs at client concurrency 1, no failures or retries. Quantiles are nearest-rank; these are local measurements, not load-test or production SLOs.

| Stage | p50 ms | p95 ms |
| --- | ---: | ---: |
| Enqueue to claim (DB) | 2533.63 | 2685.73 |
| Claim to persisted completion (DB; includes worker calls) | 21.05 | 29.61 |
| Enqueue to persisted completion (DB) | 2552.52 | 2708.06 |
| Application POST to first completed GET (includes polling lag) | 2694.61 | 2954.97 |

Automated suites: 172 Python tests (worker and evaluation), 60 targeted Backend tests, and 67 Frontend tests passed.

## Handoff and remaining checks

- **Đại Hưng:** confirm comparable-score order and treatment of historical rows, review persisted metadata and rollback/reprocess scope. No implicit bulk rescore.
- **Việt Khang / Bảo Khanh:** replay list, modal and podium with fresh application IDs on the shared RC; use backend rank and `rankingScore`, not client-side `overallScore` sorting. Check the existing UI’s “Dự phòng” wording for synthetic hybrid: it identifies synthetic SHA-256, but the recorded run configured that provider directly and both backend fallback flags are `false`.
- **Independent reviewer:** resolve 2 pilot labels and validate an independent holdout before making a quality claim or changing threshold settings. Live OpenAI and shared RC are unverified. No video was recorded.
