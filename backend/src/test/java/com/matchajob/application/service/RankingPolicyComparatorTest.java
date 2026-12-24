package com.matchajob.application.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.application.dto.ApplicationRankingItem;
import com.matchajob.application.dto.ApplicationRankingResponse;
import com.matchajob.application.repository.ApplicationRepository;
import com.matchajob.application.repository.ApplicationStatusHistoryRepository;
import com.matchajob.cv.repository.ApplicationCvSnapshotRepository;
import com.matchajob.cv.repository.CvVersionRepository;
import com.matchajob.matching.repository.MatchResultRepository;
import com.matchajob.processing.service.ProcessingJobService;
import com.matchajob.security.ResourceOwnershipService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@DisplayName("RankingPolicyComparator & Pagination Stability Tests (ranking-policy-v1)")
class RankingPolicyComparatorTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    @Test
    @DisplayName("synthetic80 (rule_score=100) outranks legacy100 and legacy85 under ranking-policy-v1")
    void synthetic80_outranksLegacy100AndLegacy85() {
        ApplicationRankingItem legacy100 = ApplicationRankingItem.builder()
                .applicationId(UUID.fromString("00000000-0000-0000-0000-000000000003"))
                .overallScore(100)
                .skillsScore(100)
                .experienceScore(100)
                .appliedAt(Instant.parse("2026-12-04T12:00:00Z"))
                .scoringMode("rule_based_fallback")
                .scoringSource("deterministic_rule_engine")
                .algorithmVersion("baseline-rule-v1.0.0")
                .semanticSource("unknown")
                .embeddingCompatible(false)
                .build();
        RankingPolicyComparator.enrich(legacy100, Map.of());

        ApplicationRankingItem legacy85 = ApplicationRankingItem.builder()
                .applicationId(UUID.fromString("00000000-0000-0000-0000-000000000004"))
                .overallScore(85)
                .skillsScore(85)
                .experienceScore(85)
                .appliedAt(Instant.parse("2026-12-04T12:00:00Z"))
                .build();
        RankingPolicyComparator.enrich(legacy85, Map.of());

        ApplicationRankingItem synthetic80 = ApplicationRankingItem.builder()
                .applicationId(UUID.fromString("00000000-0000-0000-0000-000000000002"))
                .overallScore(80)
                .skillsScore(100)
                .experienceScore(100)
                .appliedAt(Instant.parse("2026-12-04T12:05:00Z"))
                .scoringMode("hybrid")
                .scoringSource("deterministic_rule_engine")
                .fallbackUsed(false)
                .algorithmVersion("baseline-rule-v1.0.0")
                .semanticSource("deterministic_sha256_synthetic")
                .embeddingCompatible(true)
                .build();
        RankingPolicyComparator.enrich(synthetic80, Map.of("rule_score", 100));

        List<ApplicationRankingItem> list = new ArrayList<>(List.of(legacy85, legacy100, synthetic80));
        list.sort(RankingPolicyComparator.COMPARATOR);

        assertThat(list).extracting(ApplicationRankingItem::getApplicationId)
                .containsExactly(
                        synthetic80.getApplicationId(),
                        legacy100.getApplicationId(),
                        legacy85.getApplicationId()
                );
        assertThat(synthetic80.getRankingScore()).isEqualTo(100);
        assertThat(synthetic80.getRankingScoreBasis()).isEqualTo("rule_score_synthetic_adjusted");
        assertThat(legacy100.getIsLegacy()).isTrue();
        assertThat(legacy85.getIsLegacy()).isTrue();
    }

    @Test
    void externalEmbeddingProvenanceIsIndependentOfScoringFallback() {
        var item = ApplicationRankingItem.builder()
                .overallScore(91).scoringMode("hybrid").semanticSource("external_embedding_provider")
                .algorithmVersion("baseline-rule-v1.1.0").fallbackUsed(true)
                .embeddingCompatible(true).embeddingFallbackUsed(false).build();
        RankingPolicyComparator.enrich(item, Map.of("rule_score", 87));
        assertThat(item.getRankingScore()).isEqualTo(91);
        assertThat(item.getRankingScoreBasis()).isEqualTo("real_hybrid");
        assertThat(item.getProvenanceTier()).isEqualTo("REAL_HYBRID");
    }

    @Test
    void unverifiedHybridUsesRuleEvidenceOnly() {
        for (Boolean embeddingFallback : java.util.Arrays.asList(true, null)) {
            var item = ApplicationRankingItem.builder()
                    .overallScore(91).scoringMode("hybrid").semanticSource("external_embedding_provider")
                    .algorithmVersion("baseline-rule-v1.1.0")
                    .embeddingCompatible(true).embeddingFallbackUsed(embeddingFallback).build();
            RankingPolicyComparator.enrich(item, Map.of("rule_score", 0));
            assertThat(item.getRankingScore()).isZero();
            assertThat(item.getRankingScoreBasis()).isEqualTo("rule_score_fallback");
            assertThat(item.getProvenanceTier()).isEqualTo("LEGACY_OR_FALLBACK");
            assertThat(item.getIsLegacy()).isTrue();
        }
    }

    @Test
    void invalidRuleScoresDoNotBecomeComparableScores() {
        for (Number invalid : List.of(Double.NaN, Double.POSITIVE_INFINITY, -0.1, 100.1, 4294967296L)) {
            var item = ApplicationRankingItem.builder().overallScore(80).scoringMode("hybrid")
                    .semanticSource("deterministic_sha256_synthetic").build();
            RankingPolicyComparator.enrich(item, Map.of("rule_score", invalid));
            assertThat(item.getRuleScore()).isNull();
            assertThat(item.getRankingScore()).isEqualTo(80);
        }
    }

    @Test
    @DisplayName("Shuffled canonical fixture ranking-policy-expected.json always sorts to exact expectedOrder")
    void canonicalFixture_matchesExpectedOrder() throws Exception {
        Path fixturePath = Path.of("..", "docs", "contracts", "fixtures", "ranking-policy-expected.json");
        if (!Files.exists(fixturePath)) {
            fixturePath = Path.of("docs", "contracts", "fixtures", "ranking-policy-expected.json");
        }
        JsonNode root = MAPPER.readTree(Files.readString(fixturePath));

        List<UUID> expectedOrder = new ArrayList<>();
        for (JsonNode idNode : root.get("expectedOrder")) {
            expectedOrder.add(UUID.fromString(idNode.asText()));
        }

        List<ApplicationRankingItem> items = new ArrayList<>();
        for (JsonNode node : root.get("items")) {
            Map<String, Object> breakdown = MAPPER.convertValue(
                    node.get("breakdown"), new TypeReference<>() {});
            ApplicationRankingItem item = ApplicationRankingItem.builder()
                    .applicationId(UUID.fromString(node.get("applicationId").asText()))
                    .overallScore(node.get("overallScore").isNull() ? null : node.get("overallScore").asInt())
                    .skillsScore(node.get("skillsScore").isNull() ? null : node.get("skillsScore").asInt())
                    .experienceScore(node.get("experienceScore").isNull() ? null : node.get("experienceScore").asInt())
                    .appliedAt(Instant.parse(node.get("appliedAt").asText()))
                    .scoringMode(node.get("scoringMode").isNull() ? null : node.get("scoringMode").asText())
                    .scoringSource(node.get("scoringSource").isNull() ? null : node.get("scoringSource").asText())
                    .provider(node.get("provider").isNull() ? null : node.get("provider").asText())
                    .fallbackUsed(node.get("fallbackUsed").isNull() ? null : node.get("fallbackUsed").asBoolean())
                    .algorithmVersion(node.get("algorithmVersion").isNull() ? null : node.get("algorithmVersion").asText())
                    .semanticSource(node.get("semanticSource").isNull() ? null : node.get("semanticSource").asText())
                    .embeddingCompatible(node.get("embeddingCompatible").isNull() ? null : node.get("embeddingCompatible").asBoolean())
                    .embeddingFallbackUsed(node.path("embeddingFallbackUsed").isBoolean()
                            ? node.path("embeddingFallbackUsed").asBoolean() : null)
                    .build();
            RankingPolicyComparator.enrich(item, breakdown);
            items.add(item);
        }

        Collections.shuffle(items, new Random(42));
        items.sort(RankingPolicyComparator.COMPARATOR);

        assertThat(items).extracting(ApplicationRankingItem::getApplicationId)
                .containsExactlyElementsOf(expectedOrder);
    }

    @Test
    @DisplayName("getJobRankings pagination slices deterministically and preserves global 1-based rank matching podium")
    @SuppressWarnings("unchecked")
    void getJobRankings_paginationAndPodiumConsistency() {
        JdbcClient jdbc = mock(JdbcClient.class);
        ApplicationService service = new ApplicationService(
                mock(ApplicationRepository.class), mock(ApplicationStatusHistoryRepository.class),
                mock(CvVersionRepository.class), mock(ApplicationCvSnapshotRepository.class),
                mock(MatchResultRepository.class), mock(ProcessingJobService.class),
                new ApplicationStateMachine(), jdbc, mock(ResourceOwnershipService.class));

        List<ApplicationRankingItem> seeded = List.of(
                rankedItem("00000000-0000-0000-0000-000000000001", 95),
                rankedItem("00000000-0000-0000-0000-000000000002", 90),
                rankedItem("00000000-0000-0000-0000-000000000003", 85),
                rankedItem("00000000-0000-0000-0000-000000000004", 70),
                rankedItem("00000000-0000-0000-0000-000000000005", null)
        );

        var spec = mock(JdbcClient.StatementSpec.class);
        var querySpec = mock(JdbcClient.MappedQuerySpec.class);
        when(jdbc.sql(anyString())).thenReturn(spec);
        when(spec.param(any())).thenReturn(spec);
        when(spec.query(any(RowMapper.class))).thenReturn(querySpec);
        when(querySpec.list()).thenReturn(seeded);

        UUID jobId = UUID.randomUUID();
        ApplicationRankingResponse page0 = service.getJobRankings(jobId, null, null, null, 0, 2);
        ApplicationRankingResponse page1 = service.getJobRankings(jobId, null, null, null, 1, 2);
        ApplicationRankingResponse page2 = service.getJobRankings(jobId, null, null, null, 2, 2);
        ApplicationRankingResponse podium = service.getJobRankings(jobId, null, null, null, 0, 3);

        assertThat(page0.getRankingPolicyVersion()).isEqualTo(RankingPolicyComparator.POLICY_VERSION);
        assertThat(page0.getTotalCandidates()).isEqualTo(5);
        assertThat(page0.getTotalPages()).isEqualTo(3);
        assertThat(page0.getLast()).isFalse();
        assertThat(page0.getItems()).extracting(ApplicationRankingItem::getRanking).containsExactly(1, 2);

        assertThat(page1.getItems()).extracting(ApplicationRankingItem::getRanking).containsExactly(3, 4);
        assertThat(page1.getLast()).isFalse();

        assertThat(page2.getItems()).extracting(ApplicationRankingItem::getRanking).containsExactly(5);
        assertThat(page2.getLast()).isTrue();

        assertThat(podium.getItems()).extracting(ApplicationRankingItem::getApplicationId)
                .containsExactly(
                        UUID.fromString("00000000-0000-0000-0000-000000000001"),
                        UUID.fromString("00000000-0000-0000-0000-000000000002"),
                        UUID.fromString("00000000-0000-0000-0000-000000000003")
                );
    }

    @Test
    @DisplayName("getJobRankings applies minScore against comparable rankingScore so synthetic80 (rule=100) stays eligible")
    @SuppressWarnings("unchecked")
    void getJobRankings_minScoreFiltersOnComparableRankingScore() {
        JdbcClient jdbc = mock(JdbcClient.class);
        ApplicationService service = new ApplicationService(
                mock(ApplicationRepository.class), mock(ApplicationStatusHistoryRepository.class),
                mock(CvVersionRepository.class), mock(ApplicationCvSnapshotRepository.class),
                mock(MatchResultRepository.class), mock(ProcessingJobService.class),
                new ApplicationStateMachine(), jdbc, mock(ResourceOwnershipService.class));

        ApplicationRankingItem synthetic80 = ApplicationRankingItem.builder()
                .applicationId(UUID.fromString("00000000-0000-0000-0000-000000000002"))
                .overallScore(80)
                .skillsScore(100)
                .experienceScore(100)
                .appliedAt(Instant.parse("2026-12-04T12:05:00Z"))
                .scoringMode("hybrid")
                .scoringSource("deterministic_rule_engine")
                .fallbackUsed(false)
                .algorithmVersion("baseline-rule-v1.2.0")
                .semanticSource("deterministic_sha256_synthetic")
                .embeddingCompatible(true)
                .build();
        RankingPolicyComparator.enrich(synthetic80, Map.of("rule_score", 100));

        ApplicationRankingItem legacy70 = rankedItem("00000000-0000-0000-0000-000000000004", 70);
        ApplicationRankingItem unscored = rankedItem("00000000-0000-0000-0000-000000000005", null);

        var spec = mock(JdbcClient.StatementSpec.class);
        var querySpec = mock(JdbcClient.MappedQuerySpec.class);
        when(jdbc.sql(anyString())).thenReturn(spec);
        when(spec.param(any())).thenReturn(spec);
        when(spec.query(any(RowMapper.class))).thenReturn(querySpec);
        when(querySpec.list()).thenReturn(List.of(legacy70, synthetic80, unscored));

        ApplicationRankingResponse filtered = service.getJobRankings(UUID.randomUUID(), null, null, 85);
        assertThat(filtered.getTotalCandidates()).isEqualTo(1);
        assertThat(filtered.getItems()).hasSize(1);
        assertThat(filtered.getItems().get(0).getApplicationId()).isEqualTo(synthetic80.getApplicationId());
        assertThat(filtered.getItems().get(0).getRanking()).isEqualTo(1);
        assertThat(filtered.getItems().get(0).getRankingScore()).isEqualTo(100);
    }

    private ApplicationRankingItem rankedItem(String id, Integer score) {
        ApplicationRankingItem item = ApplicationRankingItem.builder()
                .applicationId(UUID.fromString(id))
                .overallScore(score)
                .skillsScore(score)
                .experienceScore(score)
                .appliedAt(Instant.parse("2026-12-04T12:00:00Z"))
                .build();
        RankingPolicyComparator.enrich(item, Map.of());
        return item;
    }
}
