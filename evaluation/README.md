# MatchaJob AI Matching Evaluation & Freeze Framework

- **Owner:** Khải Vạn (`Zikenic`)
- **Module:** AI Model Freeze, Offline Evaluation, Stability & Latency Benchmark
- **Frozen Version:** `1.0.0-demo-freeze` ([`model_freeze_manifest.json`](./model_freeze_manifest.json))
- **Full Report:** [`docs/AI_MODEL_FREEZE_AND_METHODOLOGY_REPORT.md`](../docs/AI_MODEL_FREEZE_AND_METHODOLOGY_REPORT.md)

---

## P7: Current local evaluation, rank latency, and queue latency

The numbered sections below describe the historical `1.0.0-demo-freeze` at revision `3b468a8`. Its manifest and expected benchmark snapshot remain unchanged. Current tests verify that the historical artifact hashes and unchanged settings still match the manifest, and compare live P7 outputs to the separate [v1.1 deterministic snapshot](./results/expected_benchmark_snapshot_v1_1.json). To rerun the original v1.0 snapshot exactly, use revision `3b468a8`.

- **P7-27:** [Local pilot/holdout runner](./run_p7_matching_eval.py) compares the rule-only score and offline 60/40 hybrid. Thresholds `50, 60, 65, 70, 75, 80, 85` are swept **only on pilot**; each profile selects its highest F1, breaking ties by recall then higher threshold. Holdout reports the fixed pilot choice and configured `50`/`70` without retuning. The unchanged pilot has 18 pairs with proposed annotations and two unresolved shortlist labels (omitted only from classification). The [15-pair holdout](./datasets/synthetic_holdout_cv_jd_eval_dataset.json) is disjoint, synthetic and not independently reviewed. Each split/profile is scored afresh 30 times; score/rank repeatability is not evidence of real-world validity.
- **P7-08:** [Rank latency runner](../ai-worker/benchmarks/benchmark_rank_latency.py) sends batches of 1, 10 and 50 synthetic CVs to the actual `/api/v1/match/rank` route with one request at a time. Default mode is the **in-process ASGI test client**, not a network/service measurement. The optional HTTP mode measures an explicitly supplied worker; it never falls back to in-process timings on an error. Both record raw samples, p50/p95/p99 (nearest rank), validation and deterministic scorer provenance. Backend, queue, external embeddings, persistence and document extraction are outside this rank-route measurement.

In the [30-round local report](./results/p7_matching_eval_local.json), both profiles returned identical full results across all rounds on each split (zero rank reversals and zero maximum score standard deviation). Pilot pooled pairwise accuracy was 95.24% rule-only and 97.62% offline hybrid, both with expected NDCG@3 of 1.0000. Compared with the same harness on the pre-P7 scorer, synthetic holdout pooled pairwise accuracy rose from 86.67% to 93.33% for rule-only and from 85.00% to 91.67% for hybrid; expected NDCG@3 rose from 0.8758 to 0.9294 in both profiles.

| Profile | Pilot-selected threshold | Pilot F1 at selected threshold | Synthetic holdout F1 at selected threshold | Synthetic holdout F1 at configured 70 |
|---|---:|---:|---:|---:|
| Rule-only | 60 | 1.0000 | 0.8571 | 0.9231 |
| Offline hybrid | 50 | 0.9231 | 0.8000 | 1.0000 |

The configured threshold happens to perform better on these authored holdout cases. That result does not select a replacement threshold or establish production accuracy, and the synthetic embeddings do not measure semantic quality. One observed taxonomy gap is that the Vietnamese QA fixture states Selenium, Python and Git as must-haves, but the scorer recognizes only Python and Git from that requirement. The fixture labels still reflect the written JD.

From the repository root in PowerShell:

```powershell
$env:PYTHONPATH = 'ai-worker'
$env:AI_PROVIDER = 'deterministic'
uv run --python 3.12 --with-requirements ai-worker/requirements.txt python evaluation/run_p7_matching_eval.py --rounds 30 --output evaluation/results/p7_matching_eval_local.json
uv run --python 3.12 --with-requirements ai-worker/requirements.txt python ai-worker/benchmarks/benchmark_rank_latency.py --warmup 5 --iterations 50 --output evaluation/results/p7_rank_latency_asgi.json
uv run --python 3.12 --with-requirements ai-worker/requirements.txt python -m pytest -p no:cacheprovider -q ai-worker/tests evaluation/test_ranking_metrics.py evaluation/test_input_robustness.py evaluation/test_p7_matching_eval.py evaluation/test_model_freeze_reproducibility.py
```

To measure HTTP when no worker is already running, start a standalone worker in a separate shell (same environment variables as above), then run the client command in the original shell:

```powershell
uv run --python 3.12 --with-requirements ai-worker/requirements.txt python -m uvicorn app.main:app --host 127.0.0.1 --port 18081 --log-level warning --no-access-log
uv run --python 3.12 --with-requirements ai-worker/requirements.txt python ai-worker/benchmarks/benchmark_rank_latency.py --worker-url http://127.0.0.1:18081 --warmup 5 --iterations 50 --output evaluation/results/p7_rank_latency_worker_http.json
```

The local rank runs returned the following client latencies (milliseconds, 50 successful measured requests after five warmups per size, one request at a time):

| Synthetic CVs/request | [In-process ASGI](./results/p7_rank_latency_asgi.json) p50 / p95 / p99 | [Standalone loopback HTTP](./results/p7_rank_latency_worker_http.json) p50 / p95 / p99 |
|---|---:|---:|
| 1 | 1.99 / 2.34 / 2.58 | 1.94 / 2.57 / 2.67 |
| 10 | 12.08 / 13.64 / 14.09 | 12.29 / 14.82 / 15.03 |
| 50 | 51.69 / 59.81 / 83.31 | 49.94 / 65.85 / 84.32 |

For serialized, end-to-end queue timings on an **already running isolated dev stack**, opt in to persistent synthetic API data with the following command. The runner never starts or changes the Compose stack, and uses read-only SQL to verify each exact queued processing job. Client observation includes poll lag; claim-to-completion includes worker calls and persistence, not isolated worker compute.

In the [local queue run](./results/p7_matching_queue_local.json#L949-L969), all 30 applications completed on their first attempt. The matching API returned the expected scores and skills with the v1.1 rule and normalizer versions and deterministic SHA-256 embedding provenance. Read-only database timestamps show that the median queue wait was much longer than the median claim-to-completion time. These are serialized local timings, not throughput or external AI measurements.

| Local queue timing (ms) | p50 | p95 | p99 |
|---|---:|---:|---:|
| Queued to claimed | 2,533.626 | 2,685.726 | 2,692.749 |
| Claimed to completed | 21.051 | 29.607 | 35.594 |
| Queued to completed | 2,552.516 | 2,708.064 | 2,718.893 |
| Client POST to first completed GET (250 ms polling) | 2,694.614 | 2,954.965 | 2,955.610 |

```powershell
uv run --python 3.12 --with-requirements ai-worker/requirements.txt python scripts/contract-tests/benchmark_matching_queue.py --base http://127.0.0.1:18085/api --project matchajob-p7-zikenic --env-file .env.example --jobs 30 --allow-write-test-data --output evaluation/results/p7_matching_queue_local.json
```

---

## P7 follow-up: Queue workload reproduction

The same [queue runner](../scripts/contract-tests/benchmark_matching_queue.py) can measure one application in flight at a time or enqueue a workload of distinct CV versions before polling. It measures Backend application POST round-trip separately from DB queue wait and claim-to-persistence. It does not time isolated Backend compute; claim-to-persistence includes worker calls. Preflight job creation, document upload, and extraction are outside all timed stages. The worker rank route's batch measurement above is a different workload: one worker request with 1/10/50 texts.

Run only against the already running **isolated** test stack with its existing Compose environment (including credentials set privately), with no other test load:

```powershell
$common = @('--base', 'http://127.0.0.1:18085/api', '--project', 'matchajob-p7-zikenic', '--env-file', '.env.example', '--timeout', '240', '--allow-write-test-data')
$runner = 'scripts/contract-tests/benchmark_matching_queue.py'
uv run --python 3.12 --with-requirements scripts/contract-tests/requirements.txt python $runner @common --jobs 30 --output p7_queue_workload_1.json
uv run --python 3.12 --with-requirements scripts/contract-tests/requirements.txt python $runner @common --burst --jobs 10 --output p7_queue_workload_10.json
uv run --python 3.12 --with-requirements scripts/contract-tests/requirements.txt python $runner @common --burst --jobs 50 --output p7_queue_workload_50.json
```

See the [QA latency table](../docs/qa/p7-zikenic-ai-worker/self-test.md#live-trace-and-latency) for the observed results and caveats.

## 1. Overview

This directory contains the frozen configuration manifest, reproducible benchmark runner, and offline evaluation suite for the MatchaJob CV–JD parsing, normalization, and matching pipeline:
1. **Model & Contract Freeze Verification:** Validates live Python constants, Backend properties (`application.yml`, `MatchingScoringProperties.java`), pinned dependencies, and SHA-256 checksums of schemas/fixtures.
2. **Parsing & Normalization Verification:** Expected-vs-actual validation across 13 fixed CV/JD fixtures (PDF/DOCX, EN/VI, minimal, unrelated, corrupt, unsupported).
3. **Ranking Quality & Classification Accuracy:** Pairwise Ranking Accuracy, tie-aware NDCG@3, confusion matrices, threshold sweeps (`50–85`), and weight sweeps on the 18-pair frozen pilot dataset ([`datasets/pilot_cv_jd_eval_dataset.json`](./datasets/pilot_cv_jd_eval_dataset.json), `1.1.0-frozen`).
4. **Determinism, Stability & Fallback Resilience:** 30-iteration variance checks (`σ = 0.0`) and OpenAI outage fallback / experience-gating verification.
5. **Latency Profiling:** 18-stage processing time benchmark (`warmup=5`, `iterations=50`).

> **Important Transparency Note on Embedding Provider Mode:** All reproducible offline metrics in this folder execute under **`AI_PROVIDER=deterministic`** (`deterministic-sha256-1536d-v1`, zero-network SHA-256 + trigonometric 1536d vectors) and **not** live OpenAI `text-embedding-3-small` API calls. Because SHA-256 vectors are nearly orthogonal (`semantic_score ≈ 50.0`), hybrid scores for strong candidates are compressed into `72–80`, which explains why `shortlist_threshold=70` yields `Precision=1.0000` with `Recall=0.5000` in deterministic mode while `review_threshold=50` achieves `Recall=1.0000`.

---

## 2. Frozen Configurations Benchmarked

| Profile | Config Version | Rule / Semantic Weights | Shortlist / Review Thresholds | Embedding Mode |
|---|---|---|---|---|
| **Demo Default Hybrid** | `v1.0-hybrid-60-40` | `0.60` / `0.40` | `70` / `50` | `deterministic-sha256-1536d-v1` (or `text-embedding-3-small` in prod) |
| **Pure Rule Baseline / Fallback** | `v1.0-rule-baseline-100-0` | `1.00` / `0.00` | `70` / `50` | Disabled (`semantic_weight=0.00`) |

---

## 3. Key Verified Results (Seed `20261120`, Dataset `1.1.0-frozen`)

| Metric | Frozen Hybrid (`0.60 / 0.40`, SHA-256) | Pure Rule Baseline (`1.00 / 0.00`) |
|---|---:|---:|
| **Parsing & Normalization Fixed Fixtures** | **13 / 13 PASS** | **13 / 13 PASS** |
| **Pooled Pairwise Accuracy** | **97.62%** (`40/42` concordant, `0` discordant, `2` ties) | **95.24%** (`38/42` concordant, `0` discordant, `4` ties) |
| **Macro Pairwise Accuracy** | **98.67%** (Backend `0.96`, Fullstack `1.00`, Data Analyst `1.00`) | **97.33%** (Backend `0.92`, Fullstack `1.00`, Data Analyst `1.00`) |
| **Expected Macro NDCG@3** | **1.0000** (`has_top_k_ties=false` across all 3 JDs) | **1.0000** |
| **Shortlist Classification (`TH=70`)** | Precision `1.0000`, Recall `0.5000`, F1 `0.6667` (`TP=3, FP=0, TN=10, FN=3`) | Precision `1.0000`, Recall `0.6667`, F1 `0.8000` (`TP=4, FP=0, TN=10, FN=2`) |
| **Review Classification (`TH=50`)** | Precision `0.8571`, Recall `1.0000`, F1 `0.9231` (`TP=6, FP=1, TN=9, FN=0`) | Precision `0.8571`, Recall `1.0000`, F1 `0.9231` (`TP=6, FP=1, TN=9, FN=0`) |
| **30-Run Stability & Sanity** | Repeatability `100%` (`σ = 0.0`), Sanity `100%` | Repeatability `100%` (`σ = 0.0`), Sanity `100%` |
| **Fallback & Resilience Suite** | **6 / 6 PASS** | **6 / 6 PASS** |

Saved reproducible artifacts:
- Expected deterministic snapshot: [`results/expected_benchmark_snapshot.json`](./results/expected_benchmark_snapshot.json)
- Latest full run output (including 18-stage latencies): [`results/final_benchmark_results.json`](./results/final_benchmark_results.json)

---

## 4. Reproduction Commands

For exact historical snapshot verification, use revision `3b468a8`. Running the original v1.0 snapshot comparison on a newer revision reports intentional model drift. From that revision's repository root:

```powershell
$env:PYTHONPATH="ai-worker"

# 1. Run full reproducible benchmark and verify exact expected-vs-actual match
uv run --python 3.12 --with-requirements ai-worker/requirements.txt python evaluation/run_final_benchmark.py `
  --seed 20261120 --warmup 5 --iterations 50 --stability-iterations 30 `
  --output evaluation/results/final_benchmark_results.json `
  --verify-expected evaluation/results/expected_benchmark_snapshot.json

# 2. Run ranking & threshold sweep engine standalone
uv run --python 3.12 --with-requirements ai-worker/requirements.txt python evaluation/evaluate_matching.py

# 3. Run 30-iteration stability benchmark standalone
uv run --python 3.12 --with-requirements ai-worker/requirements.txt python evaluation/evaluate_stability.py

# 4. Run full Python test suite (AI Worker + Evaluation + Freeze Reproducibility)
uv run --python 3.12 --with-requirements ai-worker/requirements.txt python -m pytest -p no:cacheprovider -v `
  ai-worker/tests evaluation/test_ranking_metrics.py evaluation/test_input_robustness.py evaluation/test_model_freeze_reproducibility.py
```

---

## 5. Documented Limitations

1. **Synthetic SHA-256 Compression:** Local SHA-256 vectors score near `50.0` regardless of lexical similarity, compressing top hybrid scores below `80`.
2. **Closed Skill Taxonomy & Negation Blindness:** `CANONICAL_SKILL_MAP` covers 75 canonical skills without negation-scope awareness (observed on `pair-009` and `pair-010`, where negated skills such as *"Chưa có kinh nghiệm với React"* still match).
3. **Regex Experience Modifier Gap & Binary Gating Cliff:** Modified experience phrases (e.g., `"4+ years of hands-on experience"` in `job-en-backend-sr`) fall back to skills-only evaluation, and matching `>= 1` required skill unlocks 100% of experience credit.
4. **Pending Ground-Truth Annotations:** `pair-009` and `pair-010` remain `shortlist_eligible: null` pending human reviewer confirmation.
