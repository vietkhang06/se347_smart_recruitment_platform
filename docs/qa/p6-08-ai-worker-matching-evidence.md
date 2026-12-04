# P6-08 — AI Worker & Matching Evaluation Evidence Report

- **Owner:** Khải Vạn (`Zikenic`)
- **Freeze Version:** `1.0.0-demo-freeze` ([`evaluation/model_freeze_manifest.json`](../../evaluation/model_freeze_manifest.json))
- **Report Date:** `2026-12-04` (Target milestone date: `02/12` — **2 days overdue**, see Section 9)
- **Task Completion Status:** **Implementation & E2E Verified at Commit `a29f3c5` (`a29f3c51f6eb1f8c1a087569324022f6edb67676`)** — all Round 2 P6-08 provenance/compatibility/UI fixes, automated test suites, and isolated Docker E2E + browser checks are green; live `api.openai.com` remains **`BLOCKED`** (no `AI_API_KEY` provisioned) and **joint cross-team sign-off remains pending**. Historical results in Section 7.2 are superseded.
- **Reviewers / Contract Counterparts:** Đại Hưng (Backend CV & retry contract), Việt Khang (Score & ranking UI)
- **External Provider Scope:** Offline deterministic + HTTP-mocked OpenAI failure tests (`AI_PROVIDER=deterministic`); live `api.openai.com` E2E is **BLOCKED** (no paid `AI_API_KEY` provisioned).

---

## 1. Audit Findings & Fixes Applied

Before submitting P6-08 evidence, an end-to-end audit of `ai-worker/`, `evaluation/`, `backend/`, and `frontend/` identified four concrete gaps:

| # | Gap Found in Audit | Impact | Fix Implemented |
|---|---|---|---|
| 1 | **Cross-platform SHA-256 drift on Windows checkout:** `evaluation/test_model_freeze_reproducibility.py` failed on `evaluation/datasets/pilot_cv_jd_eval_dataset.json` (CRLF on Windows vs LF hash in manifest), and `.gitattributes` did not mark `*.pdf` / `*.docx` as `binary`. | 2 reproducibility tests failed (`103 passed, 2 failed`). | Normalized `\r\n` → `\n` for text artifacts (`.json`, `.py`, `.txt`, `.md`) in [`sha256_file`](../../evaluation/run_final_benchmark.py) and reused it in [`test_model_freeze_reproducibility.py`](../../evaluation/test_model_freeze_reproducibility.py); added `*.pdf binary` and `*.docx binary` to [`.gitattributes`](../../.gitattributes); refreshed all 22 LF/binary hashes in [`model_freeze_manifest.json`](../../evaluation/model_freeze_manifest.json). |
| 2 | **Implicit fallback / missing provenance in `calculate_match` and UI:** `OpenAIProvider.calculate_match` silently delegated to `DeterministicTestProvider` without marking `provider`, `scoring_source`, or `fallback_used`; `MatchingResultPanel.jsx` hid `breakdown` inside a collapsed `<details>` element. | Could conceal when fallback rule-based scoring ran instead of an external LLM/semantic scorer. | Added `provider`, `scoring_source`, `fallback_used` (plus `fallback_reason` and warning log in `OpenAIProvider`) in [`providers.py`](../../ai-worker/app/services/providers.py); rendered visible provenance/fallback badges (`data-testid="matching-provenance"`) in [`MatchingResultPanel.jsx`](../../frontend/src/components/matching/MatchingResultPanel.jsx). |
| 3 | **Missing multi-CV ranking endpoint on AI Worker:** `ai-worker/app/api/cv.py` only exposed single-pair `POST /api/v1/match/score`, requiring callers to sort manually. | No direct worker endpoint to rank multiple CVs for one JD with deterministic tie-breaking and top-level provenance. | Added `RankCandidateInput`, `MatchRankRequest`, `RankedCandidateResult`, `MatchRankResponse` in [`ai.py`](../../ai-worker/app/schemas/ai.py) and `POST /api/v1/match/rank` in [`cv.py`](../../ai-worker/app/api/cv.py) with tests in [`test_match_ranking.py`](../../ai-worker/tests/test_match_ranking.py). |
| 4 | **Frozen fixture & snapshot alignment:** `docs/contracts/fixtures/ai-match-score-response.json` and `evaluation/results/expected_benchmark_snapshot.json` needed alignment with the new `breakdown` provenance fields. | Snapshot verification would drift after adding provenance keys. | Updated [`ai-match-score-response.json`](../contracts/fixtures/ai-match-score-response.json) and regenerated [`expected_benchmark_snapshot.json`](../../evaluation/results/expected_benchmark_snapshot.json) + [`final_benchmark_results.json`](../../evaluation/results/final_benchmark_results.json). |

---

## 2. Input & Output JSON Samples (Observed from AI Worker Endpoints)

### 2.1 `POST /api/v1/cv/extract` (PDF fixture `cv_en_backend.pdf`)

**Input:** `multipart/form-data` with `file=@ai-worker/tests/fixtures/cv_en_backend.pdf` (`873 bytes`, `application/pdf`).

**Output (`200 OK`):**
```json
{
  "raw_text": "Johnathan Doe\nEmail: john.doe@example.test | Phone: 0901234567\nSenior Backend Developer with 4 years experience in Java, Spring Boot, and PostgreSQL.\nSkills: Java, Spring Boot, PostgreSQL, Docker, AWS, Kubernetes.\nEducation: Bachelor of Computer Science, University of Science.",
  "parsed_data": {
    "full_name": "Johnathan Doe",
    "email": "john.doe@example.test",
    "phone": "0901234567",
    "job_titles": [
      "Backend Developer"
    ],
    "skills": [
      "AWS",
      "Docker",
      "Java",
      "Kubernetes",
      "PostgreSQL",
      "Spring Boot"
    ],
    "languages": [],
    "experience_years": 4,
    "work_experience": [],
    "education": "Bachelor of Computer Science, University of Science",
    "education_details": [
      {
        "degree": "Bachelor",
        "institution": "Bachelor of Computer Science, University of Science",
        "field_of_study": null,
        "graduation_year": null
      }
    ]
  },
  "char_count": 277,
  "page_count": 1
}
```

### 2.2 `POST /api/v1/match/score` — Deterministic vs OpenAI Fallback Provenance

**Input:**
```json
{
  "job_id": "job-en-backend-sr",
  "job_title": "Senior Java Backend Developer",
  "job_description": "Build microservices",
  "job_requirements": "4 years experience with Java, Spring Boot, PostgreSQL, Docker, Kubernetes, AWS.",
  "cv_text": "Johnathan Doe\nEmail: john.doe@example.test | Phone: 0901234567\nSenior Backend Developer with 4 years experience in Java, Spring Boot, and PostgreSQL.\nSkills: Java, Spring Boot, PostgreSQL, Docker, AWS, Kubernetes.\nEducation: Bachelor of Computer Science, University of Science.",
  "candidate_skills": ["AWS", "Docker", "Java", "Kubernetes", "PostgreSQL", "Spring Boot"]
}
```

**Output (`AI_PROVIDER=deterministic`, `200 OK`):**
```json
{
  "overall_score": 100,
  "skills_score": 100,
  "experience_score": 100,
  "breakdown": {
    "algorithm_version": "baseline-rule-v1.0.0",
    "provider": "deterministic",
    "scoring_source": "deterministic_rule_engine",
    "fallback_used": false,
    "required_skills": ["AWS", "Docker", "Java", "Kubernetes", "PostgreSQL", "Spring Boot"],
    "required_skills_matched": ["AWS", "Docker", "Java", "Kubernetes", "PostgreSQL", "Spring Boot"],
    "missing_skills": [],
    "experience_gated": false,
    "candidate_experience_years": 4,
    "required_experience_years": 4
  },
  "rationale": "Candidate matches all 6 required skill(s) with 4 of 4 required year(s) of experience."
}
```

**Output (`OpenAIProvider` fallback when external LLM scoring is unavailable/unenabled, `200 OK`):**
```json
{
  "overall_score": 100,
  "skills_score": 100,
  "experience_score": 100,
  "breakdown": {
    "algorithm_version": "baseline-rule-v1.0.0",
    "provider": "openai",
    "scoring_source": "deterministic_rule_fallback",
    "fallback_used": true,
    "required_skills": ["AWS", "Docker", "Java", "Kubernetes", "PostgreSQL", "Spring Boot"],
    "required_skills_matched": ["AWS", "Docker", "Java", "Kubernetes", "PostgreSQL", "Spring Boot"],
    "missing_skills": [],
    "experience_gated": false,
    "candidate_experience_years": 4,
    "required_experience_years": 4,
    "fallback_reason": "external_llm_scoring_not_enabled_using_frozen_rule_engine"
  },
  "rationale": "Candidate matches all 6 required skill(s) with 4 of 4 required year(s) of experience."
}
```

### 2.3 `POST /api/v1/match/rank` — Multi-CV Ranking for 1 JD

**Input:**
```json
{
  "job_id": "job-p608-demo",
  "job_title": "Senior Java Backend Developer",
  "job_description": "Build distributed microservices.",
  "job_requirements": "4 years experience with Java, Spring Boot, PostgreSQL, Docker, Kubernetes, AWS.",
  "candidates": [
    {
      "candidate_id": "cand-en-pdf",
      "cv_text": "Johnathan Doe\nEmail: john.doe@example.test | Phone: 0901234567\nSenior Backend Developer with 4 years experience in Java, Spring Boot, and PostgreSQL.\nSkills: Java, Spring Boot, PostgreSQL, Docker, AWS, Kubernetes.\nEducation: Bachelor of Computer Science, University of Science."
    },
    {
      "candidate_id": "cand-vi-docx",
      "cv_text": "Nguyễn Văn An. Lập trình viên Backend với 4 năm kinh nghiệm Java, Spring Boot, PostgreSQL, Docker."
    },
    {
      "candidate_id": "cand-unrelated",
      "cv_text": "Jane Designer. Graphic Designer with 3 years experience in Photoshop, Figma."
    }
  ]
}
```

**Output (`200 OK`):**
```json
{
  "job_id": "job-p608-demo",
  "job_title": "Senior Java Backend Developer",
  "total_candidates": 3,
  "provider": "deterministic",
  "scoring_source": "deterministic_rule_engine",
  "fallback_used": false,
  "algorithm_version": "baseline-rule-v1.0.0",
  "ranked_candidates": [
    {
      "rank": 1,
      "candidate_id": "cand-en-pdf",
      "overall_score": 100,
      "skills_score": 100,
      "experience_score": 100,
      "breakdown": {
        "algorithm_version": "baseline-rule-v1.0.0",
        "provider": "deterministic",
        "scoring_source": "deterministic_rule_engine",
        "fallback_used": false,
        "required_skills": ["AWS", "Docker", "Java", "Kubernetes", "PostgreSQL", "Spring Boot"],
        "required_skills_matched": ["AWS", "Docker", "Java", "Kubernetes", "PostgreSQL", "Spring Boot"],
        "missing_skills": [],
        "experience_gated": false,
        "candidate_experience_years": 4,
        "required_experience_years": 4
      },
      "rationale": "Candidate matches all 6 required skill(s) with 4 of 4 required year(s) of experience."
    },
    {
      "rank": 2,
      "candidate_id": "cand-vi-docx",
      "overall_score": 80,
      "skills_score": 67,
      "experience_score": 100,
      "breakdown": {
        "algorithm_version": "baseline-rule-v1.0.0",
        "provider": "deterministic",
        "scoring_source": "deterministic_rule_engine",
        "fallback_used": false,
        "required_skills": ["AWS", "Docker", "Java", "Kubernetes", "PostgreSQL", "Spring Boot"],
        "required_skills_matched": ["Docker", "Java", "PostgreSQL", "Spring Boot"],
        "missing_skills": ["AWS", "Kubernetes"],
        "experience_gated": false,
        "candidate_experience_years": 4,
        "required_experience_years": 4
      },
      "rationale": "Candidate matches 4 of 6 required skill(s) with 4 of 4 required year(s) of experience. Missing skills: AWS, Kubernetes."
    },
    {
      "rank": 3,
      "candidate_id": "cand-unrelated",
      "overall_score": 0,
      "skills_score": 0,
      "experience_score": 0,
      "breakdown": {
        "algorithm_version": "baseline-rule-v1.0.0",
        "provider": "deterministic",
        "scoring_source": "deterministic_rule_engine",
        "fallback_used": false,
        "required_skills": ["AWS", "Docker", "Java", "Kubernetes", "PostgreSQL", "Spring Boot"],
        "required_skills_matched": [],
        "missing_skills": ["AWS", "Docker", "Java", "Kubernetes", "PostgreSQL", "Spring Boot"],
        "experience_gated": true,
        "candidate_experience_years": 3,
        "required_experience_years": 4
      },
      "rationale": "Candidate matches 0 of 6 required skill(s). Experience credit (3 of 4 year(s)) is gated to 0% because no required technical skills were verified. Missing skills: AWS, Docker, Java, Kubernetes, PostgreSQL, Spring Boot."
    }
  ]
}
```

### 2.4 `POST /api/v1/embeddings` (Fallback Label on Provider Failure)

When `AI_PROVIDER=openai` and upstream fails (empty key, `401`, `429`, `500`, `TimeoutException`, `ConnectError`, malformed dimension/NaN), `OpenAIProvider.generate_embeddings_with_model` returns `"model": "deterministic-sha256-1536d-v1-fallback"` (when `AI_EMBEDDING_FALLBACK_ENABLED=true`) or HTTP `503` (when `AI_EMBEDDING_FALLBACK_ENABLED=false`) so fallback is never hidden.

---

## 3. Expected vs Actual Ranking (18 Pairs Across 3 JDs)

Source: [`evaluation/results/final_benchmark_results.json`](../../evaluation/results/final_benchmark_results.json) (seed `20261120`, dataset `1.1.0-frozen`).

| Job ID | Pair ID | CV ID | Rel Grade | Expected Order | Hybrid Rank | Hybrid Score | Rule Rank | Rule Score | Skills Score | Exp Score | Semantic Score |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `job-en-backend-sr` | `pair-001` | `cv-en-sr-java-perfect` | 4 | 1 | 1 | 74 | 1 | 86 | 86 | — | 57.0 |
| `job-en-backend-sr` | `pair-018` | `cv-edge-excessive-length` | 3 | 2 | 2 | 62 | 2 | 71 | 71 | — | 49.4 |
| `job-en-backend-sr` | `pair-002` | `cv-en-sr-java-standard` | 3 | 2 | 3 | 55 | 3 | 57 | 57 | — | 51.1 |
| `job-en-backend-sr` | `pair-003` | `cv-en-mid-java-partial` | 2 | 3 | 4 | 38 | 4 | 29 | 29 | — | 50.5 |
| `job-en-backend-sr` | `pair-004` | `cv-en-frontend-react` | 1 | 4 | 5 | 21 | 5 | 0 | 0 | — | 52.5 |
| `job-en-backend-sr` | `pair-005` | `cv-en-graphic-designer` | 0 | 5 | 6 | 20 | 6 | 0 | 0 | — | 49.7 |
| `job-en-backend-sr` | `pair-006` | `cv-en-missing-skills-high-exp` | 1 | 5 | 7 | 20 | 7 | 0 | 0 | — | 49.5 |
| `job-en-backend-sr` | `pair-007` | `cv-en-minimal-unspecified` | 0 | 7 | 8 | 20 | 8 | 0 | 0 | — | 48.9 |
| `job-vi-fullstack-mid` | `pair-008` | `cv-vi-fullstack-excellent` | 4 | 1 | 1 | 72 | 1 | 87 | 78 | 100 | 50.1 |
| `job-vi-fullstack-mid` | `pair-011` | `cv-vi-junior-fullstack` | 2 | 4 | 2 | 44 | 2 | 40 | 44 | 33 | 50.0 |
| `job-vi-fullstack-mid` | `pair-009` | `cv-vi-backend-pure` | 2 | 2 | 3 | 35 | 3 | 26 | 44 | 0 | 49.6 |
| `job-vi-fullstack-mid` | `pair-010` | `cv-vi-frontend-react-only` | 2 | 3 | 4 | 32 | 4 | 20 | 33 | 0 | 50.0 |
| `job-vi-fullstack-mid` | `pair-012` | `cv-vi-marketing-digital` | 0 | 5 | 5 | 20 | 5 | 0 | 0 | 0 | 50.8 |
| `job-en-data-analyst` | `pair-013` | `cv-en-senior-bi-analyst` | 4 | 1 | 1 | 80 | 1 | 100 | 100 | 100 | 49.5 |
| `job-en-data-analyst` | `pair-014` | `cv-en-mid-sql-analyst` | 3 | 2 | 2 | 58 | 2 | 64 | 40 | 100 | 50.2 |
| `job-en-data-analyst` | `pair-015` | `cv-en-python-backend-dev` | 2 | 3 | 3 | 51 | 3 | 52 | 20 | 100 | 49.2 |
| `job-en-data-analyst` | `pair-016` | `cv-en-fresh-finance-grad` | 1 | 4 | 4 | 27 | 4 | 12 | 20 | — | 50.1 |
| `job-en-data-analyst` | `pair-017` | `cv-en-culinary-chef` | 0 | 5 | 5 | 20 | 5 | 0 | 0 | 0 | 49.8 |

*Note on `job-vi-fullstack-mid` (`pair-011` vs `pair-009`, `pair-010`):* All three have `relevance_grade = 2` (so there are `0` discordant pairs on ground-truth relevance grades); `pair-011` scores higher because the CV reports 1 year of experience (`experience_score=33`) whereas `pair-009` and `pair-010` report 0 years (`experience_score=0`).

---

## 4. Fixture Counts & Pass/Fail Summary

| Suite | Fixtures / Cases | Passed | Failed | Notes |
|---|---:|---:|---:|---|
| **Parsing & Normalization (Benchmark Suite 1)** | 13 (`6` valid CVs PDF/DOCX EN/VI + `3` corrupt/unsupported files + `4` EN/VI JDs) | **13** | 0 | Exact match on name, email, phone, skills, experience, languages, and expected error messages |
| **Fallback & Resilience (Benchmark Suite 4)** | 6 (empty key, `401`/`429`/`500`, timeout fallback + strict 503, experience gating) | **6** | 0 | All fallback paths preserve explicit `*-fallback` tag |
| **Determinism & Stability (30 Repeats)** | 30 repeated runs × 3 candidates | **30/30** | 0 | `all_scores_identical_across_runs = True`, `score_std_dev_max = 0.0`, `observed_rank_reversals = 0` |
| **AI Worker + Evaluation Pytest Suite** | 111 tests (`ai-worker/tests` + `evaluation/`) | **111** | 0 | Includes PDF/DOCX EN/VI, corrupt/oversized/double-extension files, OpenAI error/fallback mocks, multi-CV ranking, freeze SHA-256 & snapshot verification |
| **Frontend Matching & Ranking Vitest** | 42 tests (`matching-contract.test.js`, `matching-result.test.jsx`, `ranking.test.jsx`) | **42** | 0 | Includes honest synthetic SHA-256 fallback badges in `MatchingResultPanel` & `RankingView`, plus neutral legacy degradation |
| **Backend Matching & Ranking Unit/Slice Tests (Full Offline Suite)** | 417 tests (`mvn -B test "-Dtest=*Test,!*IT*,!*IntegrationTest*,!JobQueryPerformanceAndStatsTest"`) | **417** | 0 | Full non-DB unit/slice suite; excludes `*IT*` and `JobQueryPerformanceAndStatsTest` (2 tests requiring live PostgreSQL on `:5433`). Verifies `semantic_source="deterministic_sha256_synthetic"` while preserving worker `fallback_used=false`, plus legacy/null/malformed `mr.breakdown` degradation |

**Checksum & Fixture Integrity Proof:**
- `git diff -- evaluation/datasets/ evaluation/results/expected_benchmark_snapshot.json` shows **0 bytes changed**; no evaluation pair, expected rank, or CV/JD fixture was altered to make tests pass.
- All 8 binary fixtures (`*.pdf`, `*.docx`) in `ai-worker/tests/fixtures/` were verified byte-for-byte against `git show HEAD:<path>` (`raw_disk == manifest == HEAD`), and `.gitattributes` now pins `*.pdf binary` and `*.docx binary` so Windows CRLF checkouts cannot alter binary hashes.

---

## 5. Ranking Quality, Precision / Recall / F1

| Mode | Comparable Pairs | Concordant | Ties | Discordant | Pooled Pairwise Acc | Macro Pairwise Acc | NDCG@3 | TH=70 TP/FP/TN/FN | TH=70 Precision | TH=70 Recall | TH=70 F1 |
|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|
| **Frozen Hybrid (`60/40`, deterministic SHA-256)** | 42 | 40 | 2 | 0 | **0.9762** | **0.9867** | **1.0000** | `3 / 0 / 10 / 3` | **1.0000** | **0.5000** | **0.6667** |
| **Rule Baseline (`100/0`, fallback)** | 42 | 38 | 4 | 0 | **0.9524** | **0.9733** | **1.0000** | `4 / 0 / 10 / 2` | **1.0000** | **0.6667** | **0.8000** |

*Note:* 2 pairs in `pilot_cv_jd_eval_dataset.json` are excluded from binary classification (`evaluated_pairs = 16`, `unresolved_pairs_pending_reviewer = 2`).

**Why Hybrid (`60/40`) trails Rule (`100/0`) at Threshold `70` — Design Decision, Threshold Tuning & Sample Limits:**
- Under `AI_PROVIDER=deterministic`, `deterministic-sha256-1536d-v1` generates pseudo-random orthogonal unit vectors from SHA-256 hashes (carrying **zero true semantic signal**). Consequently, cosine distances cluster near `1.0`, compressing `semantic_score` around `~50/100`.
- Blending `0.60 * rule_score + 0.40 * ~50` pulls strong matches (`rule_score = 71–87`) down to `hybrid_score = 62–74`, pushing borderline positives below `shortlist_threshold = 70` (lowering Recall from `0.6667` to `0.5000` and F1 from `0.8000` to `0.6667`).
- **Decision on Hybrid Default (`v1.0-hybrid-60-40`):** Hybrid `60/40` is intentionally kept as the frozen Backend default so that `pgvector` cosine storage/retrieval and hybrid fusion run end-to-end in staging/production when real `text-embedding-3-small` vectors are active, while flagging synthetic demo vectors explicitly via `semantic_source = "deterministic_sha256_synthetic"` (and keeping `fallback_used = false` unless an actual provider failure occurred). Deployments running strictly in offline deterministic mode that want pure rule-based Recall (`0.6667` at TH=70) without SHA-256 vector dilution should override `MATCHAJOB_SCORING_RULE_WEIGHT=1.00` and `MATCHAJOB_SCORING_SEMANTIC_WEIGHT=0.00`.
- **In-sample tuning caveat:** `review_threshold = 50` (`Recall = 1.0000`, `F1 = 0.9231`) was selected/verified on the **same 18 pilot pairs** used to evaluate it (in-sample threshold sweep, not an out-of-sample holdout split).
- **Statistical caveat:** `Precision = 1.0000` is observed only on **18 pilot pairs across 3 synthetic JDs** (`16` evaluated for binary classification). This sample size is a deterministic sanity check and is **too small** to generalize production precision/recall claims.

### Threshold Sweep (`Hybrid 60/40` / `Rule 100/0`)

| Threshold | Hybrid P / R / F1 | Rule Baseline P / R / F1 |
|---:|---|---|
| **50** (`review_threshold`) | `0.8571` / `1.0000` / `0.9231` | `0.8571` / `1.0000` / `0.9231` |
| **60** | `1.0000` / `0.6667` / `0.8000` | `1.0000` / `0.8333` / `0.9091` |
| **65** | `1.0000` / `0.5000` / `0.6667` | `1.0000` / `0.6667` / `0.8000` |
| **70** (`shortlist_threshold`) | `1.0000` / `0.5000` / `0.6667` | `1.0000` / `0.6667` / `0.8000` |
| **75** | `1.0000` / `0.1667` / `0.2857` | `1.0000` / `0.5000` / `0.6667` |
| **80** | `1.0000` / `0.1667` / `0.2857` | `1.0000` / `0.5000` / `0.6667` |
| **85** (`strong_match_tier`) | `0.0000` / `0.0000` / `0.0000` | `1.0000` / `0.5000` / `0.6667` |

---

## 6. Latency Profile (`p50` / `p95`, Warmup = 5, Iterations = 50)

**Measurement Scope:** All 18 stages below measure **local deterministic CPU execution** (`AI_PROVIDER=deterministic`, zero network calls, `warmup=5`, `iterations=50`, `seed=20261120`) inside Python `3.12.14` on Windows. They **do not** include live OpenAI HTTP round-trip latency or Spring Boot/PostgreSQL network hops.

Source: [`evaluation/results/final_benchmark_results.json`](../../evaluation/results/final_benchmark_results.json).

| Stage | Fixture | p50 (ms) | p95 (ms) | Mean (ms) |
|---|---|---:|---:|---:|
| Document Extraction | PDF Extraction (EN, 873 B) | 0.786 | 1.140 | 0.887 |
| Document Extraction | PDF Extraction (Minimal, 598 B) | 0.455 | 0.697 | 0.492 |
| Document Extraction | DOCX Extraction (EN, 36.9 KB) | 6.531 | 27.099 | 9.345 |
| Document Extraction | DOCX Extraction (VI, 36.9 KB) | 6.473 | 26.922 | 9.850 |
| Normalization | CV Normalization (EN text, ~1.2 KB) | 2.220 | 2.693 | 2.257 |
| Normalization | CV Normalization (VI text, ~1.2 KB) | 1.511 | 1.933 | 1.585 |
| Normalization | JD Normalization (EN free-form, 633 B) | 2.053 | 2.628 | 2.115 |
| Normalization | JD Normalization (VI free-form, 839 B) | 2.057 | 2.570 | 2.162 |
| Baseline Matching | Matching Calculation (EN candidate & JD) | 2.516 | 2.818 | 2.579 |
| Baseline Matching | Matching Calculation (VI candidate & JD) | 1.860 | 2.190 | 1.908 |
| End-to-End Pipeline | End-to-End EN (DOCX extract -> Match) | 10.612 | 30.775 | 13.892 |
| End-to-End Pipeline | End-to-End VI (DOCX extract -> Match) | 10.097 | 30.058 | 13.172 |
| Embedding (Synthetic) | Synthetic 1536d SHA-256 (1 chunk) | 0.647 | 0.722 | 0.656 |
| Embedding (Synthetic) | Synthetic 1536d SHA-256 (Batch 10 chunks) | 6.671 | 7.668 | 6.802 |
| Embedding (Synthetic) | Synthetic 1536d SHA-256 (Batch 50 chunks) | 33.618 | 37.017 | 34.150 |
| Batch Rank (Local Sim) | Local Simulation (1 candidate vs 1 JD) | 2.678 | 3.247 | 2.782 |
| Batch Rank (Local Sim) | Local Simulation (10 candidates vs 1 JD) | 28.977 | 35.047 | 29.377 |
| Batch Rank (Local Sim) | Local Simulation (50 candidates vs 1 JD) | 163.057 | 206.200 | 162.868 |

---

## 7. Live End-to-End Cross-Check (AI Worker → Backend API → Frontend UI)

### 7.1 Fresh provenance repair rerun — current evidence

**Revision identity:** Commit A `a29f3c51f6eb1f8c1a087569324022f6edb67676` (`a29f3c5`, on top of `9a6c2d58a12842b6b449b2aa2edd6937778ed7a2`). Zero code/test/migration diff exists between Commit A (`a29f3c5`) and the exact source tree verified by this Docker E2E + browser run (all 34 files verified against [`p6-08-provenance-rerun/source-manifest.json`](p6-08-provenance-rerun/source-manifest.json)).

Fresh isolated stack: `p608-review` (pgvector PostgreSQL 16, rebuilt AI Worker on `:18084`, rebuilt Backend on `:18083`, rebuilt Frontend on `:15174`). Existing application stacks were not modified. Real HTTP registration/company/job creation, CV upload/extraction, application creation, asynchronous `POST /match` (**202**, then polling `GET /match`), and Backend Ranking API were exercised. No scores were seeded. Matching scheduler was enabled; synchronous CV extraction used `?sync=true`.

Job: `3fb373bc-306c-463e-9a13-fe7a0ccf8ec8` (`Senior Java Backend Developer d2d11742`). Run ID `d2d11742`. Raw JSON evidence is in [`p6-08-provenance-rerun/`](p6-08-provenance-rerun/).

| Scenario | Application ID | Observed API result | Browser result |
|---|---|---|---|
| `cv_en_backend.pdf`, compatible deterministic CV/JD | `09a2d3e2-e2ed-4047-b9b0-e388ed438dc9` | Hybrid **80**, rule **100**, semantic **49.3** (rounded **49**); cosine distance **1.0138**; `embedding_compatible=true`, `semantic_source=deterministic_sha256_synthetic`, raw `embedding_source=deterministic_sha256`, model `deterministic-sha256-1536d-v1`, scoring `fallback_used=false`, embedding `embedding_fallback_used=false` | Ranking and modal show **80/100**, confirmed synthetic warning badge (`bg-warning`: `Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)`) and separate info scoring badge (`bg-info`: `Chấm điểm: deterministic_rule_engine`). |
| `cv_vi_backend.docx`, compatible deterministic CV/JD | `06a32a15-263f-44c8-aa81-ebef081dd034` | Hybrid **68**, rule **80**, semantic **49.4** (rounded **49**); cosine distance **1.0122**; same confirmed provenance and independent false flags | Ranking shows **68%**, skills **67%**, experience **100%**, synthetic `bg-warning` badge + `bg-info` scoring badge. |
| `cv_unrelated.docx`, compatible deterministic CV/JD | `04293a21-a34b-4c33-81fb-d2dd5d76b0b9` | Hybrid **20**, rule **0**, semantic **49.0** (rounded **49**); cosine distance **1.0206**; experience gated; same confirmed provenance | Ranking shows **20%**, skills/experience **0%**, synthetic `bg-warning` badge + `bg-info` scoring badge. |
| Controlled legacy CV metadata absent | `0ae4e71f-bc4f-44d8-a73f-f2472dd06568` | **100** unchanged rule score; `scoring_mode=rule_based_fallback`, `embedding_compatible=false`, semantic score/similarity/cosine **null**, `semantic_source=unknown`, `embedding_fallback_used=null`, scoring `fallback_used=false` | Ranking podium/list and MatchingResultPanel show **100/100**; **neutral gray** (`bg-secondary`) `Nguồn embedding: Không xác định`, separate yellow (`bg-warning`) `Chấm điểm: Rule-based dự phòng`. No claim that SHA-256 fallback was used. |

The controlled legacy scenario stripped only the six CV provenance columns in this disposable test database **before matching**; it did not change its vector, CV text, or score. It ranks first after inclusion because rule-only **100** exceeds the synthetic Hybrid **80**. This is the specified fallback behavior, not a scoring-formula change.

**Persistence/readback:** [`database-provenance.json`](p6-08-provenance-rerun/database-provenance.json) records actual CV and Job model/source/provider/fallback/dimension/space columns and `vector_dims=1536`. Matching `GET` equals the persisted result; Ranking fields (`scoringSource`, `algorithmVersion`, `embeddingSource`, `embeddingModel`, `embeddingProvider`, `embeddingFallbackUsed`, `embeddingCompatible`, `cvEmbedding`, `jobEmbedding`) match each result's breakdown. Live `EmbeddingProvenanceIT` passed (`Tests run: 1, Failures: 0`) against a disposable `pgvector/pgvector:pg16` database: V11→V12 upgrade with an existing legacy row, CV/Job round trips, upsert, mixed-space exclusion, forged dimension exclusion, and clearing metadata on legacy saves.

**Browser evidence:** [`ranking.png`](p6-08-provenance-rerun/ranking.png), [`legacy-panel.png`](p6-08-provenance-rerun/legacy-panel.png), [`synthetic-panel.png`](p6-08-provenance-rerun/synthetic-panel.png), plus `browser-*.json` DOM/class captures via headless Microsoft Edge CDP. The freshly rebuilt UI was navigated at `http://localhost:15174/employer#ranking`; modal controls were clicked for both the legacy and synthetic candidates. Unknown badges have `bg-secondary` (`Nguồn embedding: Không xác định`); synthetic badges have `bg-warning` (`Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)`); non-fallback hybrid scoring badges have `bg-info` (`Chấm điểm: deterministic_rule_engine`), while rule-based fallback scoring badges have `bg-warning` (`Chấm điểm: Rule-based dự phòng`). Browser error hooks recorded **no console errors or uncaught exceptions**. Automated screenshot vision was not used (model has no image input); screenshots were saved and DOM/class assertions verified programmatically.

**Fresh automated verification:** Backend offline suite passed **456 tests** (`mvn -B test "-Dtest=*Test,!*IT*,!*IntegrationTest*,!JobQueryPerformanceAndStatsTest"`, 0 failures/errors/skipped); live pgvector `EmbeddingProvenanceIT` passed **1 test** (`0` failures); AI Worker full suite passed **98 tests** (inside rebuilt `p608-review-ai-worker` image with repo mounted); Evaluation suite passed **20 tests**; Frontend Vitest passed **253 tests across 33 files**; frontend production build (`vite build`) passed; ESLint exited `0` (84 existing repository warnings, 0 errors). Existing dependency deprecations, jsdom navigation notice, and bundle-size warning remain nonblocking. The schema checksum in the freeze manifest was refreshed for the additive embedding response metadata; evaluation dataset, expected scoring snapshot, weights, and thresholds were not changed.

**Compatibility contract:** Only recognized, fully known metadata with matching model identity, dimension and vector space may reach cosine/Hybrid. The exact deterministic base and `-fallback` models share the same SHA-256 algorithm space and may compare; external, Python SHA-256, and the separately versioned Java stub (`java-stub-sha256-sine-1536d-v1`) spaces never compare to each other. Distance and metadata for the actually scored vector pair are returned from the same SQL snapshot, protecting match provenance against concurrent re-embedding. Unknown/mixed/different models or dimensions fall back with original rule score and null semantic fields. Per-vector metadata remains available even when the aggregate source is unknown/incompatible. Scoring `fallback_used` is never rewritten using embedding fallback status. Frontend has explicit EXTERNAL/FALLBACK/UNKNOWN embedding states independently of scoring fallback.

**Scope limits:** Actual OpenAI success and HTTP failure fallback are **mocked tests**, not live external API acceptance (`api.openai.com` remains **BLOCKED** — no `AI_API_KEY` provisioned). Human cross-team sign-off remains required before merge.

### 7.2 Historical run — superseded, NOT current acceptance

The following record predates the provenance-persistence/compatibility repair. Its source-label behavior and old claim of complete API/UI agreement must **not** be used for current acceptance. It is retained only as historical context; Section 7.1 supersedes it.

Previously ran on isolated stack `matchajob-p608` (Backend `:18081`, Frontend `:15173`):

- **Job Created:** `Senior Java Backend Developer 94525bb8` (`jobId = 6ad4244e-c202-4447-9927-669f7a775168`)
- **Requirements:** `4 years experience with Java, Spring Boot, PostgreSQL, Docker, Kubernetes, AWS.`

| Fixture Uploaded | CV Upload Status | Application ID | Backend `GET /match` & `GET /ranking` | Frontend UI (`RankingView` Podium + Rows + `MatchingResultPanel`) | Match? |
|---|---|---|---|---|---|
| `cv_en_backend.pdf` | `extracted` | `045f2b6b-4295-400a-8799-3b3073521ac5` | Rank `#1` · `overallScore=80`, `skillsScore=100`, `experienceScore=100` (`rule_score=100`, `semantic_score=50`, `scoring_mode="hybrid"`, `provider="deterministic"`, `fallback_used=false`, `semantic_source="deterministic_sha256_synthetic"` — same 4 provenance fields in `/ranking`), matched 6/6 skills (`AWS, Docker, Java, Kubernetes, PostgreSQL, Spring Boot`), missing `[]` | Podium `#1 Top Match` & List `#1`: `80%`, `Kỹ năng: 100%`, `Kinh nghiệm: 100%`, warning badge `Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)` on both podium card and row; Modal `MatchingResultPanel`: `80/100`, `100/100`, `100/100`, badges `Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)`, `Provider: deterministic`, `baseline-rule-v1.0.0`, matched 6 skills, missing `Không có mục được báo cáo.`, identical explanation string | **EXACT MATCH** |
| `cv_vi_backend.docx` | `extracted` | `804b1b12-bf82-4134-a7e5-c76cf35357b7` | Rank `#2` · `overallScore=68`, `skillsScore=67`, `experienceScore=100` (`rule_score=80`, `semantic_score=50`, `scoringMode="hybrid"`, `provider="deterministic"`, `fallbackUsed=false`, `semanticSource="deterministic_sha256_synthetic"`), matched `Docker, Java, PostgreSQL, Spring Boot`, missing `AWS, Kubernetes` | Podium `#2 Á quân` & List `#2`: `68%`, `Kỹ năng: 67%`, `Kinh nghiệm: 100%`, warning badge `Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)` on both podium card and row, identical rationale showing missing `AWS, Kubernetes` | **EXACT MATCH** |
| `cv_unrelated.docx` | `extracted` | `b54648b5-5abb-4fd1-b47c-d332931d8cff` | Rank `#3` · `overallScore=20`, `skillsScore=0`, `experienceScore=0`, `experience_gated=true` (`rule_score=0`, `semantic_score=50`, `scoringMode="hybrid"`, `provider="deterministic"`, `fallbackUsed=false`, `semanticSource="deterministic_sha256_synthetic"`), missing all 6 skills | Podium `#3 Top 3` & List `#3`: `20%`, `Kỹ năng: 0%`, `Kinh nghiệm: 0%`, warning badge `Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)` on both podium card and row, identical rationale explaining experience credit gated to 0% | **EXACT MATCH** |

**Provenance Semantics & Tie-Breaking Notes:**
- **Distinct `fallback_used` vs `semantic_source` (Risk A resolution):** `fallback_used` is preserved strictly as reported by AI Worker (`false` for intentionally configured `AI_PROVIDER=deterministic`; `true` only on actual `OpenAIProvider` fallback), while `MatchingService.integrateSemanticSimilarity` sets `semantic_source = "deterministic_sha256_synthetic"` (vs `"external_embedding_provider"`). Frontend [`matchingProvenance.js`](../../frontend/src/utils/matchingProvenance.js) uses both fields to display `"Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)"` on podium cards, list rows, and `MatchingResultPanel` without altering the worker's `fallback_used` flag. *(Minor CSS polish noted during browser check: at narrow viewports such as `1015×922`, Bootstrap's default `white-space: nowrap` visually clips the badge label inside narrow `RankingView` cards/rows while the full text remains in DOM; `MatchingResultPanel` displays it in full.)*
- **Note on `/api/v1/match/rank` vs Backend SQL ranking & Tie-Breaking (Risk D resolution):** Backend does **not** call AI Worker's `POST /api/v1/match/rank` during live application matching; Backend persists per-application scores via `POST /api/v1/match/score` (plus `pgvector` cosine distance) and ranks candidates via SQL (`GET /v1/jobs/{jobId}/applications/ranking` sorted by `overall_score DESC NULLS LAST, applied_at ASC, id ASC`). AI Worker's stateless `POST /api/v1/match/rank` (which has no `applied_at` timestamp) now sorts deterministically by `(-overall_score, candidate_id)` so it never diverges from Backend on sub-scores (`skills_score`/`experience_score`) when `overall_score` ties.

*Browser host verification:* `visited_origins: http://localhost:15173`, `blocked_origins: none`, final screenshot verified at modal open state (`CandidateDetailModal` + `MatchingResultPanel`).

---

## 8. Contract Feedback for Đại Hưng & Việt Khang

### 8.1 Feedback for Đại Hưng — CV & Retry Contract

1. **Unify `POST /v1/candidates/{candidateId}/cv` response casing (`CvUploadResponse`):**
   - [`CvUploadResponse.java`](../../backend/src/main/java/com/matchajob/cv/dto/CvUploadResponse.java) currently serializes `snake_case` (`cv_version_id`, `candidate_id`, `file_name`, `processing_job_id`, `is_active`) as documented in [`cv-upload-response-current.json`](../contracts/fixtures/cv-upload-response-current.json), while target [`cv-upload-accepted-response.json`](../contracts/fixtures/cv-upload-accepted-response.json) and all matching/application DTOs use `camelCase`. Coordinate a single cutover PR with Frontend so `ApiCvManager` and `CvController` share `camelCase` (`cvVersionId`, `processingJobId`).
2. **Preserve retry/lease error codes & backoff contract:**
   - Keep `409 MATCHING_NOT_READY` (when CV extraction is still queued/not extracted), `409 MATCHING_BACKOFF` (with `retryAfter` timestamp on active backoff), and `502 MATCHING_WORKER_UNAVAILABLE` (safe Problem Details without leaking worker/provider bodies) in [`MatchingService.java`](../../backend/src/main/java/com/matchajob/matching/service/MatchingService.java).
3. **Propagate AI Worker provenance keys cleanly:**
   - AI Worker emits `provider`, `scoring_source`, `fallback_used` (and `fallback_reason` when fallback applies) inside `breakdown`, and `MatchingService.integrateSemanticSimilarity` adds `semantic_source` (`"deterministic_sha256_synthetic"` vs `"external_embedding_provider"`) without overwriting `fallback_used`. Keep these keys intact in persistence/serialization.

### 8.2 Feedback for Việt Khang — Score & Ranking UI Contract

1. **Ranking DTO & UI provenance parity (implemented & ready for joint review):**
   - [`ApplicationRankingItem.java`](../../backend/src/main/java/com/matchajob/application/dto/ApplicationRankingItem.java), [`rankingMapper.js`](../../frontend/src/mappers/rankingMapper.js), and [`RankingView.jsx`](../../frontend/src/pages/employer/views/RankingView.jsx) now carry and display `scoringMode`, `provider`, `fallbackUsed`, and `semanticSource` directly on podium cards and ranking list rows so fallback status is never hidden behind `CandidateDetailModal` (optional UI polish: add `text-wrap text-start` on narrow `RankingView` badges).
2. **Keep `MatchingResultPanel` provenance badges & strict contract validation:**
   - [`MatchingResultPanel.jsx`](../../frontend/src/components/matching/MatchingResultPanel.jsx) renders honest warning badges (`Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)` / `Dự phòng: Thuật toán rule-based (không có vector)`) while keeping [`matchingResult.contract.js`](../../frontend/src/services/contracts/matchingResult.contract.js) top-level keys strictly unchanged.
3. **Deterministic tie-breaking alignment:**
   - Backend SQL (`overall_score DESC NULLS LAST, applied_at ASC, id ASC`) and AI Worker `POST /api/v1/match/rank` (`overall_score DESC, candidate_id ASC`) use aligned primary ordering without sub-score overrides; preserve API ordering in `RankingView.jsx` without unstable client-side re-sorts.

---

## 9. Limitations, Cross-Team Sign-Off & Schedule Status

| Check Item | Current Status | Details |
|---|---|---|
| **Live External LLM / Embedding Provider (`api.openai.com`)** | **BLOCKED (Mocked Only)** | Error/fallback paths (`401`, `429`, `500`, `TimeoutException`, `ConnectError`, wrong dimension, NaN) are verified via `unittest.mock.patch` in `test_openai_provider.py` and `run_final_benchmark.py`. Live `OpenAI` API calls were **not** executed because no paid `AI_API_KEY` is provisioned in this workspace. |
| **Joint Cross-Team Sign-Off (Đại Hưng & Việt Khang)** | **PENDING JOINT SIGN-OFF** | All implementation, live Compose E2E, and UI cross-checks were executed solo by Khải Vạn against merged `main`. Requires joint sign-off from Đại Hưng (Backend CV/retry + `ApplicationRankingItem` provenance fields) and Việt Khang (Frontend `RankingView` + `MatchingResultPanel` fallback badges). |
| **Independent Second-Reviewer Audit** | **PENDING** | Re-audit was performed by the implementing owner/agent; a second team reviewer has not yet signed off on the PR. |
| **Schedule / Deadline Check** | **OVERDUE (2 DAYS)** | Target completion date in task tracker is `02/12`; this evidence report and post-audit fixes were completed on `04/12` (`2026-12-04`). |
