# Ranking Policy Contract (`ranking-policy-v1`)

## Overview
`GET /v1/jobs/{jobId}/applications/ranking` returns a single authoritative, deterministic ranking for all list, modal, and podium views on the Frontend.

## Comparable `rankingScore` & Provenance Tiers
To avoid penalizing current synthetic SHA-256 hybrid scores (`~80` due to 40% orthogonal ~50 noise) against legacy rule-only `100` scores:
1. **Synthetic Hybrid (`deterministic_sha256_synthetic` / `java_stub_synthetic`)**:
   - When `breakdown.rule_score` is present (`0..100`), `rankingScore = rule_score` (`rankingScoreBasis = "rule_score_synthetic_adjusted"`).
   - `overallScore` remains unmodified in the DTO for transparent display.
2. **Real Hybrid** (`scoring_mode = "hybrid"`, `semantic_source = "external_embedding_provider"`, `embedding_compatible = true`, `embedding_fallback_used = false`):
   - `rankingScore = overallScore` (`rankingScoreBasis = "real_hybrid"`). The scoring engine may still be deterministic; scoring fallback and embedding fallback are independent.
3. **Rule-Based Fallback**:
   - For `scoring_mode = "rule_based_fallback"`, use a valid `rule_score`, or `overallScore` if no rule score is available.
   - For a hybrid record with unverified semantic evidence and a valid `rule_score`, compare the rule score instead of its raw hybrid total. Both paths use `rankingScoreBasis = "rule_score_fallback"`.
4. **Legacy / Unknown**:
   - Without usable rule or verified hybrid evidence, use the historical `overallScore` (`rankingScoreBasis = "legacy_overall_score"`), without promoting it to the real-hybrid tier.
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

## P7 cutover decision (pending owner review)

- Use backend `rankingScore` and the returned order for the ranking list and podium; the same comparable score drives the ranking filter and CSV (which also exports raw `overallScore` separately). The matching modal opens the same application ID and still shows the raw persisted match score and its provenance. Do not sort by raw `overallScore` client-side. Missing scores stay null/last; measured zero is a valid score. Standalone AI worker batch ranking is rule-only and is not a substitute for this application endpoint.
- Preserve persisted scores and metadata. Apply `baseline-rule-v1.1.0` and the new normalizer to new work or explicit reprocessing only; do not bulk rescore historical results during cutover. The read-time comparator may reorder mixed rows without mutating them. Re-embed explicitly before using old records lacking compatible model/space provenance as real hybrid.
- `REAL_HYBRID` strictly requires `embedding_fallback_used = false` alongside `embedding_compatible = true` and `semantic_source = "external_embedding_provider"`. We intentionally do not relax this rule when `embedding_fallback_used` is absent (`null`), and we do not bulk-backfill historical rows: `MatchingService` began persisting `embedding_compatible` and `embedding_fallback_used` together in commit `a29f3c5`, so any legacy or seeded hybrid row missing `embedding_fallback_used = false` lacks verified embedding provenance and stays in `LEGACY_OR_FALLBACK` (`isLegacy = true`, compared by valid `rule_score` or else `overallScore`) until explicitly re-embedded and reprocessed.
- Canonical mixed order is in [the fixture](fixtures/ranking-policy-expected.json): real hybrid 100 → synthetic 80 with rule 100 → legacy 100 → legacy 85 → earlier tie → later tie → synthetic 20 with rule 0 → unscored. The final UUID tie-break is ascending. Provenance only breaks equal comparable scores; it does not override a larger score.
- Before rollout: Đại Hưng confirms this order, the persisted provenance and reprocessing/rollback scope; Việt Khang and Bảo Khanh compare the same application IDs across API, list, modal, and podium. Capture the original and reprocessed result IDs, worker request/job IDs, model/space/version/fallback fields, and UI evidence. No team approval is implied by local tests. Roll back by redeploying the prior worker/backend builds; preserve new records with their original version metadata.
