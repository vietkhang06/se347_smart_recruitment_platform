# Ranking Policy Contract (`ranking-policy-v1`)

## Overview
`GET /v1/jobs/{jobId}/applications/ranking` returns a single authoritative, deterministic ranking for all list, modal, and podium views on the Frontend.

## Comparable `rankingScore` & Provenance Tiers
To avoid penalizing current synthetic SHA-256 hybrid scores (`~80` due to 40% orthogonal ~50 noise) against legacy rule-only `100` scores:
1. **Synthetic Hybrid (`deterministic_sha256_synthetic` / `java_stub_synthetic`)**:
   - When `breakdown.rule_score` is present (`0..100`), `rankingScore = rule_score` (`rankingScoreBasis = "rule_score_synthetic_adjusted"`).
   - `overallScore` remains unmodified in the DTO for transparent display.
2. **Real Hybrid (`scoring_mode = "hybrid"` and `semantic_source = "external_embedding_provider"`)**:
   - `rankingScore = overallScore` (`rankingScoreBasis = "real_hybrid"`).
3. **Rule-Based Fallback (`scoring_mode = "rule_based_fallback"`)**:
   - `rankingScore = rule_score != null ? rule_score : overallScore` (`rankingScoreBasis = "rule_score_fallback"`).
4. **Legacy / Unknown**:
   - `rankingScore = overallScore` (`rankingScoreBasis = "legacy_overall_score"`, `isLegacy = true`).
5. **Unscored (`overallScore == null`)**:
   - `rankingScore = null` (`rankingScoreBasis = "unscored"`).

## Provenance Tiers (Tie-Break Priority)
1. `REAL_HYBRID` (rank 3)
2. `CURRENT_SYNTHETIC_OR_RULE` (rank 2)
3. `LEGACY_OR_FALLBACK` (rank 1)
4. `UNSCORED` (rank 0)

## Total Deterministic Comparator Order
1. `rankingScore` DESC, NULLS LAST
2. `provenanceTier` DESC
3. `skillsScore` DESC, NULLS LAST
4. `experienceScore` DESC, NULLS LAST
5. `overallScore` DESC, NULLS LAST
6. `appliedAt` ASC, NULLS LAST (earlier applicant wins ties)
7. `applicationId` ASC, NULLS LAST (final tie-breaker)

## Pagination & Podium Consistency
- Optional query parameters `page` (0-based) and `size` (1..100, default 10).
- Global 1-based `ranking` (`1..totalCandidates`) is computed before slicing so `page=0&size=3` matches the podium and subsequent pages remain stable.
