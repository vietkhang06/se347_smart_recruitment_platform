package com.matchajob.application.service;

import com.matchajob.application.dto.ApplicationRankingItem;

import java.time.Instant;
import java.util.Comparator;
import java.util.Map;
import java.util.UUID;

/**
 * Deterministic ranking policy (ranking-policy-v1) for job application candidates.
 * Normalizes mixed provenance (real hybrid, synthetic SHA-256/stub, rule-based fallback, legacy, unknown/unscored)
 * onto a comparable 0..100 rankingScore with strict 7-tier tie-breaking.
 */
public final class RankingPolicyComparator {

    public static final String POLICY_VERSION = "ranking-policy-v1";

    public enum ProvenanceTier {
        REAL_HYBRID(3),
        CURRENT_SYNTHETIC_OR_RULE(2),
        LEGACY_OR_FALLBACK(1),
        UNSCORED(0);

        private final int rank;

        ProvenanceTier(int rank) {
            this.rank = rank;
        }

        public int rank() {
            return rank;
        }
    }

    private RankingPolicyComparator() {
    }

    public static void enrich(ApplicationRankingItem item, Map<String, Object> breakdownMap) {
        if (item == null) {
            return;
        }

        Integer overallScore = item.getOverallScore();
        Integer ruleScore = extractValidScore(breakdownMap != null ? breakdownMap.get("rule_score") : null);
        item.setRuleScore(ruleScore);

        String scoringMode = item.getScoringMode();
        String scoringSource = item.getScoringSource();
        String semanticSource = item.getSemanticSource();
        String algorithmVersion = item.getAlgorithmVersion();
        Boolean fallbackUsed = item.getFallbackUsed();
        Boolean embeddingCompatible = item.getEmbeddingCompatible();

        boolean synthetic = "deterministic_sha256_synthetic".equals(semanticSource)
                || "java_stub_synthetic".equals(semanticSource);
        ProvenanceTier tier = resolveTier(
                overallScore, scoringMode, scoringSource, semanticSource,
                algorithmVersion, fallbackUsed, embeddingCompatible, item.getEmbeddingFallbackUsed(),
                synthetic && ruleScore != null);
        boolean isLegacy = overallScore != null && (scoringMode == null || algorithmVersion == null
                || ("rule_based_fallback".equals(scoringMode) && Boolean.FALSE.equals(embeddingCompatible))
                || ("hybrid".equals(scoringMode) && !synthetic && tier != ProvenanceTier.REAL_HYBRID));
        item.setIsLegacy(overallScore == null ? null : isLegacy);
        item.setProvenanceTier(tier.name());

        if (overallScore == null) {
            item.setRankingScore(null);
            item.setRankingScoreBasis("unscored");
        } else if (synthetic && ruleScore != null) {
            item.setRankingScore(ruleScore);
            item.setRankingScoreBasis("rule_score_synthetic_adjusted");
        } else if (tier == ProvenanceTier.REAL_HYBRID) {
            item.setRankingScore(overallScore);
            item.setRankingScoreBasis("real_hybrid");
        } else if ("rule_based_fallback".equals(scoringMode)
                || ("hybrid".equals(scoringMode) && ruleScore != null)) {
            item.setRankingScore(ruleScore != null ? ruleScore : overallScore);
            item.setRankingScoreBasis("rule_score_fallback");
        } else {
            item.setRankingScore(overallScore);
            item.setRankingScoreBasis("legacy_overall_score");
        }
    }

    private static ProvenanceTier resolveTier(
            Integer overallScore,
            String scoringMode,
            String scoringSource,
            String semanticSource,
            String algorithmVersion,
            Boolean fallbackUsed,
            Boolean embeddingCompatible,
            Boolean embeddingFallbackUsed,
            boolean hasSyntheticRuleEvidence) {
        if (overallScore == null) {
            return ProvenanceTier.UNSCORED;
        }
        if ("hybrid".equals(scoringMode)
                && Boolean.TRUE.equals(embeddingCompatible)
                && "external_embedding_provider".equals(semanticSource)
                && Boolean.FALSE.equals(embeddingFallbackUsed)) {
            return ProvenanceTier.REAL_HYBRID;
        }
        if (algorithmVersion != null && (
                hasSyntheticRuleEvidence || ("rule_based_fallback".equals(scoringMode)
                        && scoringSource != null
                        && !Boolean.FALSE.equals(embeddingCompatible)
                        && !Boolean.TRUE.equals(fallbackUsed)))) {
            return ProvenanceTier.CURRENT_SYNTHETIC_OR_RULE;
        }
        return ProvenanceTier.LEGACY_OR_FALLBACK;
    }

    private static Integer extractValidScore(Object raw) {
        if (!(raw instanceof Number num)) {
            return null;
        }
        double val = num.doubleValue();
        return Double.isFinite(val) && val >= 0 && val <= 100 ? (int) Math.round(val) : null;
    }

    private static int tierRank(ApplicationRankingItem item) {
        if (item.getProvenanceTier() == null) {
            return ProvenanceTier.UNSCORED.rank();
        }
        try {
            return ProvenanceTier.valueOf(item.getProvenanceTier()).rank();
        } catch (IllegalArgumentException ex) {
            return ProvenanceTier.UNSCORED.rank();
        }
    }

    public static final Comparator<ApplicationRankingItem> COMPARATOR = Comparator
            .comparing(ApplicationRankingItem::getRankingScore, Comparator.nullsLast(Comparator.reverseOrder()))
            .thenComparing(RankingPolicyComparator::tierRank, Comparator.reverseOrder())
            .thenComparing(ApplicationRankingItem::getSkillsScore, Comparator.nullsLast(Comparator.reverseOrder()))
            .thenComparing(ApplicationRankingItem::getExperienceScore, Comparator.nullsLast(Comparator.reverseOrder()))
            .thenComparing(ApplicationRankingItem::getOverallScore, Comparator.nullsLast(Comparator.reverseOrder()))
            .thenComparing(ApplicationRankingItem::getAppliedAt, Comparator.nullsLast(Instant::compareTo))
            .thenComparing(item -> {
                UUID id = item.getApplicationId();
                return id != null ? id.toString() : null;
            }, Comparator.nullsLast(String::compareTo));
}
