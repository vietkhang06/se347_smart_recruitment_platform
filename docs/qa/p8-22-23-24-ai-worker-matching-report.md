# P8-22 · P8-23 · P8-24 — AI Worker & Matching Quality Report

**Owner:** Khải Vạn (Zikenic)
**Branch:** `feat/p8-22-23-24-ai-worker-matching`
**Base commit SHA:** `fe1b7c6` (`origin/main`)
**Implementation commit SHA (code, datasets, benchmarks):** `9a16c00` (`9a16c007f99af6bb8de8e9f377220e466e2d9735`)
**Date:** 2026-12-23
**Live OpenAI API:** **NOT executed** (no API key committed; upstream responses were simulated via mocked HTTP tests in `run_p8_23_provider_alignment_check.py` and `test_openai_provider.py`).
**Data & secret hygiene:** Synthetic data only. Zero API keys, zero JWT tokens, zero `.env` files, and zero real CVs committed.

## 1. Model, Config, and Locked Dataset Versions

| Component | Version / Value |
| :--- | :--- |
| `extractor_version` | `extractor-v1.1.0` |
| `normalizer_version` | `normalizer-v1.2.0` |
| `rule_algorithm_version` | `baseline-rule-v1.2.0` |
| `deterministic_embedding_model` | `deterministic-sha256-1536d-v1` |
| `configured_embedding_model` | `text-embedding-3-small` |
| `configured_embedding_dimension` | `1536` |
| `backend_config_version` | `v1.0-hybrid-60-40` |
| `backend_algorithm_id` | `hybrid-rule-semantic-v1` |
| `ranking_policy_version` | `ranking-policy-v1` |
| `shortlist_threshold` | `70` |
| `review_threshold` | `50` |

| Dataset | Version | LF-normalized SHA-256 | Path |
| :--- | :--- | :--- | :--- |
| `p8_22_parser_labeled` | `1.0.0-p8-22-locked` | `917d117567c72117ff3a412fcaef2ac7dd5ac7ed60793315156b0cf4eff367db` | `evaluation/datasets/p8_22_parser_labeled_dataset.json` |
| `p8_24_locked_cv_jd` | `1.0.0-p8-24-locked` | `dd6d30433c6bc3993ff9c010bf0b5a55057bf0127aae778c9d0b2f3a87f4a6bf` | `evaluation/datasets/p8_24_locked_cv_jd_eval_dataset.json` |
| `pilot_cv_jd` | `1.1.0-frozen` | `a58d24cb9bfb74a20bab4855b75033decc16586136c021cb8d8a974078ae67f9` | `evaluation/datasets/pilot_cv_jd_eval_dataset.json` |
| `synthetic_holdout_cv_jd` | `1.0.0-synthetic-holdout` | `1357e28f80146612ce25af0121d7cba9f66fec0aaa05febe7f0e75e640643716` | `evaluation/datasets/synthetic_holdout_cv_jd_eval_dataset.json` |

Historical frozen artifacts remain **untouched**: `evaluation/model_freeze_manifest.json`, `evaluation/datasets/pilot_cv_jd_eval_dataset.json`, `evaluation/datasets/synthetic_holdout_cv_jd_eval_dataset.json`, `evaluation/results/expected_benchmark_snapshot.json`, `evaluation/results/expected_benchmark_snapshot_v1_1.json`, `ai-worker/app/schemas/ai.py`, and all existing files under `ai-worker/tests/fixtures/`.

## 2. Run Environment & Conditions

- **OS / Platform:** Windows 10 (`Windows-10-10.0.19045-SP0`)
- **CPU / RAM:** AMD Ryzen 7 7700 8-Core Processor / 47.1 GB RAM
- **Runtimes:** Python 3.12.14 (via `uv` 0.12.24), Java 21.0.12.1 (Eclipse Adoptium), Maven 3.9.9, Node v24.21.0, Docker 29.8.0
- **AI Worker Provider Mode:** `AI_PROVIDER=deterministic` (`deterministic-sha256-1536d-v1`, dimension `1536`, `AI_EMBEDDING_FALLBACK_ENABLED=true` default)
- **Live Queue Benchmark Stack:** Isolated Docker Compose project `matchajob-p8-bench` (`compose.yaml` + `compose.matching-test.yaml`, PostgreSQL 16 + pgvector, Spring Boot Backend on loopback port `28085`, Python AI Worker internal network, `MATCHAJOB_MATCHING_CONCURRENCY=1`, `MATCHAJOB_CV_PROCESSING_ENABLED=false`). Torn down via `down -v` and temporary env file deleted immediately after capture.
- **Latency Methodology:** Nearest-rank percentiles (`ceil(p * n)`); Worker micro-benchmarks use `warmup=5`, `iterations=50`; live queue benchmarks run 20 sequential singleton jobs and 10 burst jobs (`poll_seconds=0.25`).

## 3. P8-22 — Labeled Parser Dataset, Fixes & Expected vs Actual

**Summary:** Before fixes (`normalizer-v1.1.0`): **24/39 PASS** (15 failed). After fixes (`normalizer-v1.2.0`): **39/39 PASS** (0 failed).

| Category | Before (`normalizer-v1.1.0`) | After (`normalizer-v1.2.0`) |
| :--- | :---: | :---: |
| `negated_skills` | 6/12 | **12/12** |
| `experience_4plus` | 3/7 | **7/7** |
| `overlapping_work_periods` | 0/5 | **5/5** |
| `missing_vs_zero` | 5/5 | **5/5** |
| `corrupt_cv` | 10/10 | **10/10** |

### Key Parser & Experience Fixes
1. **Postfix & contrast negation (`normalizer.py`):** Added `_POSTFIX_NEG_COMMA` clause splitting (avoiding variable-width lookbehind), extended `_POSTFIX_NEGATION` for EN/VI parenthetical, colon, and dash qualifiers (`(không sử dụng)`, `(not experienced)`, `: chưa có kinh nghiệm`, `: 0 năm kinh nghiệm`, `- chưa có kinh nghiệm`), and added positive contrast adjectives (`strong`, `solid`, `expert`, `vững`, `giỏi`, `rành`).
2. **`4+ năm` & Vietnamese duration expressions (`normalizer.py`):** Extended `_DURATION_PATTERNS` for `từ ... trở lên`, `hơn`, `trên`, `tối thiểu`, `>=`/`≥`, `từ 3+ năm trở lên kinh nghiệm`, and EN modifiers (`backend`, `production`, `practical`, etc.); changed `extract_experience_years()` to return `max(positive_durations)` instead of stopping at the first match.
3. **Overlapping work periods & education exclusion (`normalizer.py`, `experience.py`):** Fixed `date_range_pat` (removed broken char-class `[-–—tođến]+`), added section tracking so Education date ranges are never counted as work history, attached continuation bullet skills per work entry, implemented `parse_work_interval()`, `merge_experience_intervals()`, and `compute_non_overlapping_work_years()`, and added `work_experience`-aware non-overlapping skill-linked credit in `experience_credit()`.
4. **JD `Preferred` before `Required` (`normalizer.py`):** Stopped `preferred_match` before subsequent major section headers (`Required`, `Requirements`, `Yêu cầu`, `Bắt buộc`, `Responsibilities`, `Benefits`).
5. **Rationale consistency (`providers.py`):** Used `credit_years` instead of raw `candidate_exp` in rule-based match explanations.
6. **Missing vs explicit zero preserved:** Minimal/unknown experience stays `None` (`experience_basis="unknown"`, `experience_score=null`), while explicit zero returns `0` (`experience_basis="explicit_zero"`, `experience_score=0`).

### Full Per-Sample Expected vs Actual Table (39 Cases)

| ID | Category | Before | After | Expected | Before Actual | After Actual |
| :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| `neg-01` | `negated_skills` | PASS | **PASS** | `{"skills": ["Python"], "negated_skills": ["Java"], "experience_years": 4}` | `{"skills": ["Python"], "negated_skills": ["Java"], "experience_years": 4}` | `{"skills": ["Python"], "negated_skills": ["Java"], "experience_years": 4}` |
| `neg-02` | `negated_skills` | PASS | **PASS** | `{"skills": ["Docker", "Python"], "negated_skills": ["Kubernetes"], "experience_years": 4}` | `{"skills": ["Docker", "Python"], "negated_skills": ["Kubernetes"], "experience_years": 4}` | `{"skills": ["Docker", "Python"], "negated_skills": ["Kubernetes"], "experience_years": 4}` |
| `neg-03` | `negated_skills` | **FAIL** | **PASS** | `{"skills": ["Java", "PostgreSQL"], "negated_skills": ["Docker"]}` | `{"skills": ["Docker"], "negated_skills": ["Java", "PostgreSQL"]}` | `{"skills": ["Java", "PostgreSQL"], "negated_skills": ["Docker"]}` |
| `neg-04` | `negated_skills` | **FAIL** | **PASS** | `{"skills": ["Python"], "negated_skills": ["Kafka", "Redis"]}` | `{"skills": ["Kafka", "Python", "Redis"], "negated_skills": []}` | `{"skills": ["Python"], "negated_skills": ["Kafka", "Redis"]}` |
| `neg-05` | `negated_skills` | **FAIL** | **PASS** | `{"skills": ["Spring Boot"], "negated_skills": ["AWS"]}` | `{"skills": ["AWS"], "negated_skills": ["Spring Boot"]}` | `{"skills": ["Spring Boot"], "negated_skills": ["AWS"]}` |
| `neg-06` | `negated_skills` | **FAIL** | **PASS** | `{"skills": ["Python"], "negated_skills": ["Java"], "experience_years": 4}` | `{"skills": ["Java"], "negated_skills": ["Python"], "experience_years": 0}` | `{"skills": ["Python"], "negated_skills": ["Java"], "experience_years": 4}` |
| `neg-07` | `negated_skills` | **FAIL** | **PASS** | `{"skills": ["PostgreSQL", "Python"], "negated_skills": ["Java"]}` | `{"skills": [], "negated_skills": ["Java", "PostgreSQL", "Python"]}` | `{"skills": ["PostgreSQL", "Python"], "negated_skills": ["Java"]}` |
| `neg-08` | `negated_skills` | PASS | **PASS** | `{"skills": ["AWS", "Kubernetes"], "negated_skills": ["Docker"]}` | `{"skills": ["AWS", "Kubernetes"], "negated_skills": ["Docker"]}` | `{"skills": ["AWS", "Kubernetes"], "negated_skills": ["Docker"]}` |
| `neg-09` | `negated_skills` | PASS | **PASS** | `{"skills": ["Docker", "Kubernetes", "REST API"], "negated_skills": []}` | `{"skills": ["Docker", "Kubernetes", "REST API"], "negated_skills": []}` | `{"skills": ["Docker", "Kubernetes", "REST API"], "negated_skills": []}` |
| `neg-10` | `negated_skills` | PASS | **PASS** | `{"skills": ["Docker", "Kubernetes"], "negated_skills": []}` | `{"skills": ["Docker", "Kubernetes"], "negated_skills": []}` | `{"skills": ["Docker", "Kubernetes"], "negated_skills": []}` |
| `neg-11` | `negated_skills` | PASS | **PASS** | `{"required_skills": ["FastAPI", "Python"]}` | `{"required_skills": ["FastAPI", "Python"]}` | `{"required_skills": ["FastAPI", "Python"]}` |
| `neg-12` | `negated_skills` | **FAIL** | **PASS** | `{"required_skills": ["Java", "Spring Boot"], "preferred_skills": ["Kafka"]}` | `{"required_skills": [], "preferred_skills": ["Java", "Kafka", "Spring Boot"]}` | `{"required_skills": ["Java", "Spring Boot"], "preferred_skills": ["Kafka"]}` |
| `exp-01` | `experience_4plus` | PASS | **PASS** | `{"skills": ["Java", "Spring Boot"], "experience_years": 4}` | `{"skills": ["Java", "Spring Boot"], "experience_years": 4}` | `{"skills": ["Java", "Spring Boot"], "experience_years": 4}` |
| `exp-02` | `experience_4plus` | **FAIL** | **PASS** | `{"skills": ["Java", "PostgreSQL"], "experience_years": 4}` | `{"skills": ["Java", "PostgreSQL"], "experience_years": null}` | `{"skills": ["Java", "PostgreSQL"], "experience_years": 4}` |
| `exp-03` | `experience_4plus` | PASS | **PASS** | `{"skills": ["FastAPI", "Python"], "experience_years": 4}` | `{"skills": ["FastAPI", "Python"], "experience_years": 4}` | `{"skills": ["FastAPI", "Python"], "experience_years": 4}` |
| `exp-04` | `experience_4plus` | **FAIL** | **PASS** | `{"skills": ["Docker", "Java", "Spring Boot"], "experience_years": 4}` | `{"skills": ["Docker", "Java", "Spring Boot"], "experience_years": null}` | `{"skills": ["Docker", "Java", "Spring Boot"], "experience_years": 4}` |
| `exp-05` | `experience_4plus` | **FAIL** | **PASS** | `{"skills": ["Kubernetes", "Terraform"], "experience_years": 4}` | `{"skills": ["Kubernetes", "Terraform"], "experience_years": null}` | `{"skills": ["Kubernetes", "Terraform"], "experience_years": 4}` |
| `exp-06` | `experience_4plus` | **FAIL** | **PASS** | `{"skills": ["Docker", "Java", "Spring Boot"], "experience_years": 4}` | `{"skills": ["Docker", "Java", "Spring Boot"], "experience_years": 1}` | `{"skills": ["Docker", "Java", "Spring Boot"], "experience_years": 4}` |
| `exp-07` | `experience_4plus` | PASS | **PASS** | `{"skills": ["Java"], "experience_years": 3}` | `{"skills": ["Java"], "experience_years": 3}` | `{"skills": ["Java"], "experience_years": 3}` |
| `ovl-01` | `overlapping_work_periods` | **FAIL** | **PASS** | `{"experience_years": 3, "work_experience_count": 2, "skills": ["Docker", "Java", "PostgreSQL", "Spring Boot"], "credited_experience_years": 3, "skills_score": 100, "experience_score": 75, "overall_score": 90}` | `{"experience_years": null, "work_experience_count": 2, "skills": ["Docker", "Java", "PostgreSQL", "Spring Boot"], "credited_experience_years": null, "skills_score": 100, "experience_score": null, "overall_score": 60}` | `{"experience_years": 3, "work_experience_count": 2, "skills": ["Docker", "Java", "PostgreSQL", "Spring Boot"], "credited_experience_years": 3, "skills_score": 100, "experience_score": 75, "overall_score": 90}` |
| `ovl-02` | `overlapping_work_periods` | **FAIL** | **PASS** | `{"experience_years": 3, "work_experience_count": 2, "skills": ["Java", "PostgreSQL", "Spring Boot"]}` | `{"skills": ["Java", "PostgreSQL", "Spring Boot"], "experience_years": null, "work_experience_count": 2}` | `{"skills": ["Java", "PostgreSQL", "Spring Boot"], "experience_years": 3, "work_experience_count": 2}` |
| `ovl-03` | `overlapping_work_periods` | **FAIL** | **PASS** | `{"experience_years": 4, "work_experience_count": 2, "skills": ["Java", "PostgreSQL", "Spring Boot"], "credited_experience_years": 4, "skills_score": 100, "experience_score": 100, "overall_score": 100}` | `{"experience_years": null, "work_experience_count": 2, "skills": ["Java", "PostgreSQL", "Spring Boot"], "credited_experience_years": null, "skills_score": 100, "experience_score": null, "overall_score": 60}` | `{"experience_years": 4, "work_experience_count": 2, "skills": ["Java", "PostgreSQL", "Spring Boot"], "credited_experience_years": 4, "skills_score": 100, "experience_score": 100, "overall_score": 100}` |
| `ovl-04` | `overlapping_work_periods` | **FAIL** | **PASS** | `{"experience_years": 3, "work_experience_count": 1, "skills": ["Java", "Spring Boot"]}` | `{"skills": ["Java", "Spring Boot"], "experience_years": null, "work_experience_count": 2}` | `{"skills": ["Java", "Spring Boot"], "experience_years": 3, "work_experience_count": 1}` |
| `ovl-05` | `overlapping_work_periods` | **FAIL** | **PASS** | `{"experience_years": 6, "work_experience_count": 2, "skills": ["Java", "Spring Boot"], "credited_experience_years": 2, "experience_gated": true, "skills_score": 100, "experience_score": 50, "overall_score": 80}` | `{"experience_years": null, "work_experience_count": 2, "skills": ["Java", "Spring Boot"], "credited_experience_years": null, "experience_gated": false, "skills_score": 100, "experience_score": null, "overall_score": 60}` | `{"experience_years": 6, "work_experience_count": 2, "skills": ["Java", "Spring Boot"], "credited_experience_years": 2, "experience_gated": true, "skills_score": 100, "experience_score": 50, "overall_score": 80}` |
| `mvz-01` | `missing_vs_zero` | PASS | **PASS** | `{"skills": [], "experience_years": null, "education": null}` | `{"skills": [], "experience_years": null, "education": null}` | `{"skills": [], "experience_years": null, "education": null}` |
| `mvz-02` | `missing_vs_zero` | PASS | **PASS** | `{"experience_years": null, "skills_score": 100, "experience_score": null, "experience_basis": "unknown", "overall_score": 60}` | `{"experience_years": null, "experience_basis": "unknown", "skills_score": 100, "experience_score": null, "overall_score": 60}` | `{"experience_years": null, "experience_basis": "unknown", "skills_score": 100, "experience_score": null, "overall_score": 60}` |
| `mvz-03` | `missing_vs_zero` | PASS | **PASS** | `{"experience_years": 0, "skills_score": 100, "experience_score": 0, "experience_basis": "explicit_zero", "overall_score": 60}` | `{"experience_years": 0, "experience_basis": "explicit_zero", "skills_score": 100, "experience_score": 0, "overall_score": 60}` | `{"experience_years": 0, "experience_basis": "explicit_zero", "skills_score": 100, "experience_score": 0, "overall_score": 60}` |
| `mvz-04` | `missing_vs_zero` | PASS | **PASS** | `{"experience_years": 0, "skills_score": 100, "experience_score": 0, "experience_basis": "explicit_zero", "overall_score": 60}` | `{"experience_years": 0, "experience_basis": "explicit_zero", "skills_score": 100, "experience_score": 0, "overall_score": 60}` | `{"experience_years": 0, "experience_basis": "explicit_zero", "skills_score": 100, "experience_score": 0, "overall_score": 60}` |
| `mvz-05` | `missing_vs_zero` | PASS | **PASS** | `{"experience_years": null, "skills_score": null, "experience_score": null, "overall_score": 0}` | `{"experience_years": null, "skills_score": null, "experience_score": null, "overall_score": 0}` | `{"experience_years": null, "skills_score": null, "experience_score": null, "overall_score": 0}` |
| `cor-01` | `corrupt_cv` | PASS | **PASS** | `{"status_code": 400, "error_code": "CV_CORRUPT_FILE"}` | `{"status_code": 400, "error_code": "CV_CORRUPT_FILE"}` | `{"status_code": 400, "error_code": "CV_CORRUPT_FILE"}` |
| `cor-02` | `corrupt_cv` | PASS | **PASS** | `{"status_code": 400, "error_code": "CV_CORRUPT_FILE"}` | `{"status_code": 400, "error_code": "CV_CORRUPT_FILE"}` | `{"status_code": 400, "error_code": "CV_CORRUPT_FILE"}` |
| `cor-03` | `corrupt_cv` | PASS | **PASS** | `{"status_code": 400, "error_code": "CV_CORRUPT_FILE"}` | `{"status_code": 400, "error_code": "CV_CORRUPT_FILE"}` | `{"status_code": 400, "error_code": "CV_CORRUPT_FILE"}` |
| `cor-04` | `corrupt_cv` | PASS | **PASS** | `{"status_code": 400, "error_code": "CV_CORRUPT_FILE"}` | `{"status_code": 400, "error_code": "CV_CORRUPT_FILE"}` | `{"status_code": 400, "error_code": "CV_CORRUPT_FILE"}` |
| `cor-05` | `corrupt_cv` | PASS | **PASS** | `{"status_code": 400, "error_code": "CV_NO_EXTRACTABLE_TEXT_PDF"}` | `{"status_code": 400, "error_code": "CV_NO_EXTRACTABLE_TEXT_PDF"}` | `{"status_code": 400, "error_code": "CV_NO_EXTRACTABLE_TEXT_PDF"}` |
| `cor-06` | `corrupt_cv` | PASS | **PASS** | `{"status_code": 400, "error_code": "CV_NO_EXTRACTABLE_TEXT_DOCX"}` | `{"status_code": 400, "error_code": "CV_NO_EXTRACTABLE_TEXT_DOCX"}` | `{"status_code": 400, "error_code": "CV_NO_EXTRACTABLE_TEXT_DOCX"}` |
| `cor-07` | `corrupt_cv` | PASS | **PASS** | `{"status_code": 400, "error_code": "CV_FILE_EMPTY"}` | `{"status_code": 400, "error_code": "CV_FILE_EMPTY"}` | `{"status_code": 400, "error_code": "CV_FILE_EMPTY"}` |
| `cor-08` | `corrupt_cv` | PASS | **PASS** | `{"status_code": 400, "error_code": "CV_UNSUPPORTED_FORMAT"}` | `{"status_code": 400, "error_code": "CV_UNSUPPORTED_FORMAT"}` | `{"status_code": 400, "error_code": "CV_UNSUPPORTED_FORMAT"}` |
| `cor-09` | `corrupt_cv` | PASS | **PASS** | `{"status_code": 400, "error_code": "CV_UNSUPPORTED_FORMAT"}` | `{"status_code": 400, "error_code": "CV_UNSUPPORTED_FORMAT"}` | `{"status_code": 400, "error_code": "CV_UNSUPPORTED_FORMAT"}` |
| `cor-10` | `corrupt_cv` | PASS | **PASS** | `{"status_code": 413, "error_code": "CV_FILE_TOO_LARGE"}` | `{"status_code": 413, "error_code": "CV_FILE_TOO_LARGE"}` | `{"status_code": 413, "error_code": "CV_FILE_TOO_LARGE"}` |

## 4. P8-23 — Embedding Provider, Fallback Policy & Worker/BE/FE Alignment

**Summary:** **10/10** provider scenarios PASS | Ranking consistent across modes: **True** | Fake vectors never labeled real semantic: **True**.

### Provider & Fallback Test Matrix

| Scenario | Fallback | Upstream | Status | Expected | Actual |
| :--- | :---: | :---: | :---: | :--- | :--- |
| `openai_working_simulated_http_200_reordered_indices` | `False` | Simulated | **PASS** | `{"http_status": 200, "source": "external_model", "provider": "openai", "fallback_used": false, "vector_space": "openai:text-embedding-3-small:1536", "reordered_correctly": true}` | `{"http_status": 200, "source": "external_model", "provider": "openai", "fallback_used": false, "vector_space": "openai:text-embedding-3-small:1536", "reordered_correctly": true}` |
| `openai_timeout_fallback_enabled` | `True` | Simulated | **PASS** | `{"http_status": 200, "source": "deterministic_sha256", "model": "deterministic-sha256-1536d-v1-fallback", "fallback_used": true}` | `{"http_status": 200, "source": "deterministic_sha256", "model": "deterministic-sha256-1536d-v1-fallback", "fallback_used": true}` |
| `openai_timeout_fallback_disabled` | `False` | Simulated | **PASS** | `{"http_status": 503, "code": "EMBEDDING_UNAVAILABLE", "retryable": true}` | `{"http_status": 503, "code": "EMBEDDING_UNAVAILABLE", "retryable": true}` |
| `openai_missing_key_fallback_enabled` | `True` | Local | **PASS** | `{"http_status": 200, "source": "deterministic_sha256", "model": "deterministic-sha256-1536d-v1", "fallback_used": true, "network_calls": 0}` | `{"http_status": 200, "source": "deterministic_sha256", "model": "deterministic-sha256-1536d-v1", "fallback_used": true, "network_calls": 0}` |
| `openai_missing_key_fallback_disabled` | `False` | Local | **PASS** | `{"http_status": 503, "code": "EMBEDDING_CREDENTIALS_MISSING", "retryable": false, "network_calls": 0}` | `{"http_status": 503, "code": "EMBEDDING_CREDENTIALS_MISSING", "retryable": false, "network_calls": 0}` |
| `openai_wrong_dimension_fallback_enabled` | `True` | Simulated | **PASS** | `{"http_status": 200, "source": "deterministic_sha256", "dimension": 1536, "model": "deterministic-sha256-1536d-v1-fallback", "fallback_used": true}` | `{"http_status": 200, "source": "deterministic_sha256", "dimension": 1536, "model": "deterministic-sha256-1536d-v1-fallback", "fallback_used": true}` |
| `openai_wrong_dimension_fallback_disabled` | `False` | Simulated | **PASS** | `{"http_status": 503, "code": "EMBEDDING_UPSTREAM_INVALID", "retryable": true}` | `{"http_status": 503, "code": "EMBEDDING_UPSTREAM_INVALID", "retryable": true}` |
| `invalid_configured_dimension_rejected` | `False` | Local | **PASS** | `{"rejected_dimensions": [0, -1], "all_rejected": true}` | `{"rejected_dimensions": [0, -1], "all_rejected": true}` |
| `invalid_configured_embedding_model` | `False` | Local | **PASS** | `{"http_status": 503, "code": "EMBEDDING_CONFIG_INVALID", "retryable": false}` | `{"http_status": 503, "code": "EMBEDDING_CONFIG_INVALID", "retryable": false}` |
| `unknown_provider_configuration` | `False` | Local | **PASS** | `{"http_status": 503, "code": "PROVIDER_CONFIGURATION_ERROR", "retryable": false}` | `{"http_status": 503, "code": "PROVIDER_CONFIGURATION_ERROR", "retryable": false}` |

### Worker -> Backend API -> Frontend Label & Provenance Alignment

| Mode | Worker `source` | BE `semantic_source` | BE Rationale Label | BE Ranking Tier / Basis | FE Badge Label | FE Metric Label | Real Semantic? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| `external_openai_hybrid` | `external_model` | `external_embedding_provider` | `semantic` | `REAL_HYBRID` / `real_hybrid` | Nguồn: Hybrid (Rule + Semantic) | Độ tương đồng ngữ nghĩa | `True` |
| `deterministic_sha256_hybrid` | `deterministic_sha256` | `deterministic_sha256_synthetic` | `synthetic vector` | `CURRENT_SYNTHETIC_OR_RULE` / `rule_score_synthetic_adjusted` | Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập) | Độ tương đồng vector giả lập | `False` |
| `openai_fallback_to_sha256_hybrid` | `deterministic_sha256` | `deterministic_sha256_synthetic` | `synthetic vector` | `CURRENT_SYNTHETIC_OR_RULE` / `rule_score_synthetic_adjusted` | Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập) | Độ tương đồng vector giả lập | `False` |
| `java_stub_hybrid` | `java_stub` | `java_stub_synthetic` | `synthetic vector` | `CURRENT_SYNTHETIC_OR_RULE` / `rule_score_synthetic_adjusted` | Nguồn embedding: Vector Java stub giả lập | Độ tương đồng vector giả lập | `False` |
| `rule_only_fallback_no_embedding` | `None` | `unknown` | `None` | `CURRENT_SYNTHETIC_OR_RULE` / `rule_score_fallback` | Nguồn embedding: Không xác định | — | `False` |

### Ranking Consistency Proof
- **Deterministic order:** `[["cand-full", 100], ["cand-overlap", 90], ["cand-negated", 70], ["cand-unrelated", 0]]`
- **OpenAI (no key, rule fallback):** `[["cand-full", 100], ["cand-overlap", 90], ["cand-negated", 70], ["cand-unrelated", 0]]`
- **OpenAI (with key, rule fallback):** `[["cand-full", 100], ["cand-overlap", 90], ["cand-negated", 70], ["cand-unrelated", 0]]`
- **Backend `minScore` consistency:** `ApplicationService.getJobRankings` now applies `minScore` against `RankingPolicyComparator.rankingScore` after enrichment/sorting (matching Frontend `RankingView.jsx`), preventing `synthetic80` (`rule_score=100`) from being dropped when `minScore=85`.
- **Error-code clarity:** AI Worker returns RFC 7807 HTTP 503 with explicit `code` and `retryable` flags (`EMBEDDING_CREDENTIALS_MISSING` retryable=`false`, `EMBEDDING_CONFIG_INVALID` retryable=`false`, `EMBEDDING_UPSTREAM_INVALID` retryable=`true`, `EMBEDDING_UNAVAILABLE` retryable=`true`), mapped to safe messages in `CvProcessingOrchestrator.java`.

## 5. P8-24 — Locked Benchmark: Quality, Separate Latencies & Error Analysis

### Quality Metrics (Threshold = 70, 30 Stability Rounds)

| Dataset | Profile | TP / FP / TN / FN | Unres. | Precision | Recall | F1 | NDCG@3 | Tie-Aware NDCG@3 | Pooled Pair Acc | Reversals / StdDev |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `pilot` | `rule_only` | 5 / 0 / 10 / 1 | 2 | 1.0000 | 0.8333 | 0.9091 | 1.0000 | 1.0000 | 0.9524 | 0 / 0.0 |
| `pilot` | `offline_hybrid` | 4 / 0 / 10 / 2 | 2 | 1.0000 | 0.6667 | 0.8000 | 1.0000 | 1.0000 | 0.9762 | 0 / 0.0 |
| `synthetic_holdout` | `rule_only` | 6 / 1 / 8 / 0 | 0 | 0.8571 | 1.0000 | 0.9231 | 1.0000 | 0.9294 | 0.9333 | 0 / 0.0 |
| `synthetic_holdout` | `offline_hybrid` | 6 / 0 / 9 / 0 | 0 | 1.0000 | 1.0000 | 1.0000 | 1.0000 | 0.9294 | 0.9167 | 0 / 0.0 |
| `p8_24_locked` | `rule_only` | 10 / 4 / 10 / 2 | 0 | 0.7143 | 0.8333 | 0.7692 | 0.9387 | 0.8950 | 0.9219 | 0 / 0.0 |
| `p8_24_locked` | `offline_hybrid` | 10 / 1 / 13 / 2 | 0 | 0.9091 | 0.8333 | 0.8696 | 0.9387 | 0.8730 | 0.9062 | 0 / 0.0 |

> Note: `offline_hybrid` uses deterministic SHA-256 vectors (`~50` cosine similarity noise); it verifies pipeline/fusion behavior and **does not** measure real semantic embedding quality.

### Separate Latency Measurements (p50 / p95 / p99 in ms)

#### A. Isolated AI Worker Processing (No Queue / No DB, 5 warmup + 50 iterations)
| Measurement Boundary | Batch / Input | p50 ms | p95 ms | p99 ms |
| :--- | :--- | ---: | ---: | ---: |
| Worker `/api/v1/match/rank` (in-process ASGI) | 1 CV(s) | 2.24 | 2.67 | 2.91 |
| Worker `/api/v1/match/rank` (in-process ASGI) | 10 CV(s) | 14.93 | 16.43 | 18.31 |
| Worker `/api/v1/match/rank` (in-process ASGI) | 50 CV(s) | 70.66 | 80.23 | 92.42 |
| Worker `/api/v1/match/rank` (loopback HTTP) | 1 CV(s) | 3.35 | 4.18 | 4.51 |
| Worker `/api/v1/match/rank` (loopback HTTP) | 10 CV(s) | 23.09 | 29.66 | 30.28 |
| Worker `/api/v1/match/rank` (loopback HTTP) | 50 CV(s) | 84.30 | 121.17 | 127.98 |
| Worker `POST /api/v1/cv/extract (DOCX EN 36.9 KB)` (loopback HTTP) | 1 request | 14.70 | 36.19 | 64.21 |
| Worker `POST /api/v1/embeddings (1 chunk, 1536d SHA-256)` (loopback HTTP) | 1 request | 2.28 | 2.92 | 3.10 |
| Worker `POST /api/v1/match/score (single pair)` (loopback HTTP) | 1 request | 2.75 | 3.39 | 3.57 |

#### B. Live Isolated Stack: Queue Wait vs Worker+DB Processing vs End-to-End
| Workload | Jobs | Backend Submit HTTP p50 / p95 | DB Queue Wait (`started_at - created_at`) p50 / p95 | Claim -> Persistence (`completed_at - started_at`) p50 / p95 | DB End-to-End (`completed_at - created_at`) p50 / p95 | Client E2E (`POST -> COMPLETED GET`) p50 / p95 |
| :--- | :---: | ---: | ---: | ---: | ---: | ---: |
| Sequential singleton | 20 (100% attempt 1) | 56.34 / 72.63 | 414.18 / 621.53 | 26.29 / 35.50 | 446.76 / 647.53 | 610.93 / 873.10 |
| 10-CV burst | 10 (100% attempt 1) | 56.26 / 62.99 | 1348.56 / 2298.40 | 20.70 / 24.29 | 1370.07 / 2316.67 | 1596.83 / 2640.32 |

Verified deployed versions in both live runs (`5ecbf991f770` and `84f01bfaebf8`): `algorithm_version=baseline-rule-v1.2.0`, `normalizer_version=normalizer-v1.2.0`, `scoring_mode=hybrid`, `semantic_source=deterministic_sha256_synthetic`, `embedding_source=deterministic_sha256`, `embedding_fallback_used=false`.

### Error Analysis (`p8_24_locked` at Threshold = 70)

Note: During benchmark creation, `p8_24_locked` immediately caught a real Vietnamese duration bug (`"Yêu cầu: từ 3+ năm trở lên kinh nghiệm làm việc..."` yielded `required_experience_years=None`, inflating `p8-11` to score 100). After fixing `_DURATION_PATTERNS` Pattern 2 and re-running without altering the locked dataset, `p8-11` moved cleanly to TN (`rule=60 < 70`), `p8_24_locked` `NDCG@3` improved from `0.9267 -> 0.9387`, `PairAcc` from `0.8906 -> 0.9219` (`rule_only`) / `0.8750 -> 0.9062` (`offline_hybrid`), and `offline_hybrid` F1 from `0.8333 -> 0.8696`.

#### Profile: `rule_only` (FP=4, FN=2, Discordant=2)
| Type | Pair ID | Grade | Score (Rule / Sem) | Skills / Exp | Missing Skills | Cause | Rationale |
| :---: | :--- | :---: | :---: | :---: | :--- | :--- | :--- |
| FP | `p8-03` | 2 | 90 (90 / 50.0) | 100 / 75 | `[]` | `short_tenure_high_skill_score_linear_formula` | All skills listed, but overlapping work periods yield only 3 actual years (below 4+ years threshold). |
| FP | `p8-05` | 2 | 76 (76 / 49.7) | 60 / 100 | `["Docker", "Kubernetes"]` | `high_score_despite_missing_required_skills` | Meets duration on Java/Spring/Postgres but explicitly lacks Docker and Kubernetes. |
| FP | `p8-10` | 2 | 76 (76 / 52.1) | 60 / 100 | `["Docker", "PostgreSQL"]` | `high_score_despite_missing_required_skills` | Matches frontend + Node but explicitly negated PostgreSQL and Docker. |
| FP | `p8-22` | 2 | 76 (76 / 50.9) | 60 / 100 | `["Kubernetes", "Terraform"]` | `high_score_despite_missing_required_skills` | Good Linux/AWS/CI/CD tenure but explicitly lacks Kubernetes and Terraform. |
| FN | `p8-04` | 3 | 60 (60 / 49.9) | 100 / None | `[]` | `missing_duration_in_cv_conservative_penalty` | Strong senior profile matching all required + preferred skills, but CV omits explicit duration (hard case: missing duration penalizes score to 60 < 70). |
| FN | `p8-16` | 3 | 64 (64 / 49.6) | 40 / 100 | `["Data Warehousing", "Power BI", "Tableau"]` | `taxonomy_vocabulary_gap` | Strong real-world analytics engineer, but dbt/Airflow/BigQuery/Looker are outside canonical taxonomy (hard case: FN expected due to vocabulary gap!). |
| DISC | `p8-04` vs `p8-03` | 3 vs 2 | 60 vs 90 | — | `[]` vs `[]` | `ranking_inversion` | Higher-graded candidate scored lower (`p8-en-backend-sr`). |
| DISC | `p8-04` vs `p8-05` | 3 vs 2 | 60 vs 76 | — | `[]` vs `["Docker", "Kubernetes"]` | `ranking_inversion` | Higher-graded candidate scored lower (`p8-en-backend-sr`). |

#### Profile: `offline_hybrid` (FP=1, FN=2, Discordant=3)
| Type | Pair ID | Grade | Score (Rule / Sem) | Skills / Exp | Missing Skills | Cause | Rationale |
| :---: | :--- | :---: | :---: | :---: | :--- | :--- | :--- |
| FP | `p8-03` | 2 | 74 (90 / 50.0) | 100 / 75 | `[]` | `short_tenure_high_skill_score_linear_formula` | All skills listed, but overlapping work periods yield only 3 actual years (below 4+ years threshold). |
| FN | `p8-04` | 3 | 56 (60 / 49.9) | 100 / None | `[]` | `missing_duration_in_cv_conservative_penalty` | Strong senior profile matching all required + preferred skills, but CV omits explicit duration (hard case: missing duration penalizes score to 60 < 70). |
| FN | `p8-16` | 3 | 58 (64 / 49.6) | 40 / 100 | `["Data Warehousing", "Power BI", "Tableau"]` | `taxonomy_vocabulary_gap` | Strong real-world analytics engineer, but dbt/Airflow/BigQuery/Looker are outside canonical taxonomy (hard case: FN expected due to vocabulary gap!). |
| DISC | `p8-04` vs `p8-03` | 3 vs 2 | 56 vs 74 | — | `[]` vs `[]` | `ranking_inversion` | Higher-graded candidate scored lower (`p8-en-backend-sr`). |
| DISC | `p8-04` vs `p8-05` | 3 vs 2 | 56 vs 65 | — | `[]` vs `["Docker", "Kubernetes"]` | `ranking_inversion` | Higher-graded candidate scored lower (`p8-en-backend-sr`). |
| DISC | `p8-24` vs `p8-21` | 4 vs 3 | 79 vs 80 | — | `[]` vs `[]` | `ranking_inversion` | Higher-graded candidate scored lower (`p8-vi-devops-sr`). |

### Mitigation Recommendations
1. **`p8-03` (FP, linear tenure formula):** Overlapping periods were correctly merged to 3 years (`exp=75`, NOT `100`), so no double-counting occurred. However, `0.6*100 + 0.4*75 = 90 >= 70`. Mitigation: consider a minimum-tenure flag or reviewer badge when `experience_score < 100` for mandatory tenure JDs.
2. **`p8-05`, `p8-10`, `p8-22` (FP in `rule_only`):** Candidates match 3/5 skills (60%) and full tenure (100%), yielding `rule=76`. Mitigation: introduce a must-have core-skill ratio gate or raise the shortlist threshold once real semantic embeddings are enabled.
3. **`p8-04` (FN, missing CV duration):** Conservative policy avoids fabricating years (`experience_score=null`, `rule=60 < 70`). Mitigation: display `Kinh nghiệm trong CV: Chưa rõ` (already implemented in `MatchingResultPanel.jsx`) so recruiters review manually instead of assuming 0 years.
4. **`p8-16` (FN, taxonomy gap):** Modern stack (`dbt`, `Airflow`, `BigQuery`, `Looker Studio`) is outside the frozen v1.0 75-skill taxonomy. Mitigation: enable live semantic embeddings with an approved OpenAI key or expand taxonomy in a future major version (preserving frozen v1.0 checksums).

## 6. Automated Verification Results

| Suite | Command | Result |
| :--- | :--- | :--- |
| Python full suite | `uv run ... pytest -p no:cacheprovider -q ai-worker/tests evaluation` | **207 passed, 2 warnings** (5.97s) |
| Backend matching/ranking | `mvn -q -Dtest=HybridMatchingScoreTest,RankingPolicyComparatorTest,EmbeddingProvenanceTest,MatchingResultMapperTest,BatchRankingAndTieBreakTest,ApplicationServiceTest,MatchingServiceTest,CvProcessingPersistenceServiceTest test` | **PASS (exit 0)** |
| Frontend matching/ranking | `npm test -- src/tests/matching-provenance.test.js src/tests/matching-result.test.jsx src/tests/matching-contract.test.js src/tests/ranking-p8-order.test.jsx src/tests/ranking.test.jsx` | **94/94 passed** |
| Frontend lint & build | `npm run lint; npm run build` | **0 lint errors** (74 pre-existing warnings), build succeeded in 667ms |
| Secret & hygiene scan | Regex scan across all 35 changed/untracked files | **0 JWTs, 0 real API keys, 0 `.env` files, 0 real CVs** |

## 7. Review Follow-up (RC01–RC05) & Configurable `AI_BASE_URL`

Following review `PRR_kwDOUbP9Dc8AAAABgxUr4g` (`ja-gnahk`), this branch also includes merged `feat/ai-worker-configurable-base-url` (PR #88, commit `9f453c8`, merge `d973659`) plus fixes for RC01–RC03:

### RC01 — Duration before skill name (`normalizer.py`)
- **Root cause:** `_DURATION_PATTERNS[1]` only allowed a fixed list of adjectives between `N years of` and `experience`, rejecting phrases like `4 years of Python experience.`.
- **Fix:** Added `_DURATION_SKILL_WORDS` pattern allowing 1–4 non-negated/non-temporal tokens between duration and `experience`/`exp`/`kinh nghiệm`.
- **Result (Job: `Requires 4 years of experience with Python.`):**
  - ID `2` (`4 years of Python experience. No experience with Java.`): `60 → 100` (`credited_experience_years=4`, `basis=skill_linked_duration`).
  - ID `3` (`4 years of experience with Python. No experience with Java.`): `100` (`credited_experience_years=4`, `basis=skill_linked_duration`).
  - Vietnamese (`4 năm kinh nghiệm Python. Không có kinh nghiệm Java.`): `100` (`credited_experience_years=4`).
  - Reordered control (`5 years Python` + `2 years Java`): both orders `100` (`credited_experience_years=5`).

### RC02 — Education date ranges counted as work (`normalizer.py`)
- **Root cause:** `_EDUCATION_SECTION_HEADER` and `_OTHER_SECTION_HEADER` required end-of-line after `:`, so inline lines like `Education: 01/2018 - 01/2022 Computer Science` and `Skills: Python` did not switch sections.
- **Fix:** Added `_INLINE_EDUCATION_HEADER`, `_INLINE_WORK_HEADER`, and `_INLINE_OTHER_HEADER`, and expanded `_EDUCATION_LINE_HINT` (`computer science`, `khoa học máy tính`, `degree`, `major`, `diploma`, `student`, `sinh viên`).
- **Result:**
  - ID `5` (`Education: 01/2018 - 01/2022 Computer Science\nSkills: Python`): `100 (4 yrs) → 60 (credited=None, basis=unknown)`.
  - ID `5_vi` (`Học vấn: 01/2018 - 01/2022 Khoa học máy tính\nKỹ năng: Python`): `60 (credited=None, basis=unknown)`.
  - ID `6` (`Skills: Python`): `60 (credited=None, basis=unknown)`.
  - Concurrent work during education (`01/2020 - 01/2022`): preserved (`2 yrs`, `overall=80`).

### RC03 — Future work intervals (`normalizer.py`, `experience.py`)
- **Root cause:** `parse_work_interval()` did not reject intervals starting after `reference_date` or cap intervals ending after `reference_date`.
- **Fix:** In `parse_work_interval()`, rejected `end_idx < start_idx` and `start_idx > ref_idx`, and clamped `end_idx = min(end_idx, ref_idx)` before merging. Threaded optional `reference_date` through `extract_work_history()`, `normalize_cv()`, and `experience_credit()`.
- **Result (`reference_date=2026-12-24`):**
  - ID `4` (`Python Developer 01/2028 - 01/2033`): `100 (5 yrs) → 60 (credited=None, basis=unknown)`.
  - Ongoing (`01/2025 - Present`) & future-ending (`01/2025 - 01/2030`): both capped to `2026-12` (24 months).
  - Reversed (`01/2025 - 01/2024`): `None`.
  - Overlapping + future (`01/2024-01/2026`, `01/2025-01/2030`, `01/2028-01/2032`): future entry dropped, overlapping capped to `2026-12` → `3` years.

### RC04 — Live provider status (`BLOCKED` for live embeddings)
- Configurable `AI_BASE_URL` and router model IDs (`/`) are now merged from PR #88 (`9f453c8`).
- Tested against local 9router (`http://localhost:20128/v1`, model `cx/gpt-6-luna`, key kept out of Git):
  - `OpenAIProvider` now calls `http://localhost:20128/v1/embeddings` instead of hardcoded OpenAI.
  - `POST /v1/embeddings` returned `HTTP 400`: `Provider 'codex' does not support embeddings.` (chat-only model).
  - `POST /v1/chat/completions` returned `HTTP 200` (`model: "gpt-6-luna"`).
- **Status:** **BLOCKED** for full Worker → DB → API → FE live external embedding verification until an embedding-capable provider/model key is supplied for QA (owner: Khải Vạn). No secrets committed.

### RC05 — Regression suite & re-verification
- Added unit/regression tests for RC01, RC02, and RC03 in `ai-worker/tests/test_normalizer.py` (plus PR #88 tests in `ai-worker/tests/test_openai_provider.py`).
- Addressed follow-up review on `efa5027` in `extract_work_history()` (`ai-worker/app/services/normalizer.py`):
  1. **[P1 · RC03]** Moved `_finalize_current()` before `if interval is None: continue` so bullets under a future (`01/2028 - 01/2033`) or reversed (`01/2024 - 01/2023`) date entry never attach to the preceding valid job (`rc03-future-after-valid`: `100 → 60`, `rc03-reversed-after-valid`: `100 → 60`).
  2. **[P1 · RC02]** Skipped `section in {"education", "other"}` so date ranges inside `Certifications` / other non-work sections are never parsed as work experience (`rc02-certifications-dates`: `100 → 60`).
  3. **[P2 · RC02]** Scoped `_EDUCATION_LINE_HINT` to `section != "work"` so valid student roles under `Work Experience` (e.g. `Python Student Assistant 01/2018 - 01/2022`) are preserved (`rc02-student-assistant-work`: `60 → 100`, `credited_experience_years=4`).
- Added FastAPI `TestClient` regression test `test_pr86_followup_rank_endpoint_regressions` covering all 4 cases through `POST /api/v1/match/rank` (the 3 cases with a prior Java 2018–2022 job all score `60` with `credited_experience_years=0`, `experience_basis=unverified_scope`, `experience_gated=true`; `rc02-student-assistant-work` scores `100` with `credited_experience_years=4`).
- Addressed `Pkhang16` re-review on `bcce6a9` (`[P1 · RC02]` inline education headers with `—` / `|` / `-` delimiters):
  - Updated `_INLINE_EDUCATION_HEADER`, `_INLINE_WORK_HEADER`, and `_INLINE_OTHER_HEADER` (`ai-worker/app/services/normalizer.py`) to accept `:`, `|`, `–`, `—`, and ` - ` separators (`_INLINE_HEADER_SEP`).
  - Split education line hints into `_STRONG_EDUCATION_LINE_HINT` (university/degree/coursework lines excluded unless inside `section == "work"` with an explicit `_WORK_ROLE_LINE_HINT`) and `_WEAK_EDUCATION_LINE_HINT` (`student`/`sinh viên`, applied only when `section != "work"`).
  - Extended `test_pr86_followup_rank_endpoint_regressions` over `POST /api/v1/match/rank` to lock `Education — ...`, `Education | ...`, and `Học vấn - ...` at `60` (`credited_experience_years=0`, `experience_basis=unverified_scope`, `experience_gated=true`) alongside `Python Student Assistant` at `100` (`credited_experience_years=4`, `work_history_skill_linked`).
- Post-fix re-verification results (attached to latest commit on this branch):
  - Full Python & evaluation suite (`uv run --python 3.12 --no-project --with-requirements ai-worker/requirements.txt --with pytest --with httpx pytest -p no:cacheprovider -q ai-worker/tests evaluation`): **215 passed, 2 warnings** (9.18s).
  - `evaluation/run_p8_22_parser_eval.py`: **39/39 PASS** (0 failed).
  - `evaluation/run_p8_23_provider_alignment_check.py`: **10/10 provider cases PASS**, `ranking_consistent=True`, `no_fake_semantic=True`.
  - `evaluation/run_p8_24_benchmark.py` (locked datasets untouched): identical metrics across all datasets (`p8_24_locked` `rule_only`: P=`0.7143`, R=`0.8333`, F1=`0.7692`, NDCG@3=`0.9387`, PairAcc=`0.9219`, 0 reversals; `offline_hybrid`: P=`0.9091`, R=`0.8333`, F1=`0.8696`, NDCG@3=`0.9387`, PairAcc=`0.9062`, 0 reversals).
  - Fresh isolated AI Worker latency (`ai-worker/benchmarks/benchmark_rank_latency.py --warmup 5 --iterations 50`, in-process ASGI): **1 CV**: p50 `2.17 ms` / p95 `2.57 ms` / p99 `2.61 ms`; **10 CVs**: p50 `14.58 ms` / p95 `15.27 ms` / p99 `15.52 ms`; **50 CVs**: p50 `70.02 ms` / p95 `71.44 ms` / p99 `83.26 ms`.
  - Live Docker DB-queue & client E2E latencies: carried forward from Section 5B baseline (`414.18 / 621.53 ms` DB queue wait, `26.29 / 35.50 ms` Worker+DB, `610.93 / 873.10 ms` client E2E for 20 sequential jobs) — Docker Desktop was stopped during this host rerun, and zero Backend/DB/queue code changed since `9a16c00`.


