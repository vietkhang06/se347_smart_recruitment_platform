package com.matchajob.application.service;

import com.matchajob.application.dto.ApplicationRankingItem;
import com.matchajob.application.repository.ApplicationRepository;
import com.matchajob.application.repository.ApplicationStatusHistoryRepository;
import com.matchajob.cv.repository.ApplicationCvSnapshotRepository;
import com.matchajob.cv.repository.CvVersionRepository;
import com.matchajob.matching.repository.MatchResultRepository;
import com.matchajob.processing.service.ProcessingJobService;
import com.matchajob.security.ResourceOwnershipService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@DisplayName("Batch Ranking & Deterministic Ordering Unit Tests")
class BatchRankingAndTieBreakTest {

    private JdbcClient jdbcClient;
    private ApplicationService applicationService;

    @BeforeEach
    void setUp() {
        jdbcClient = mock(JdbcClient.class);
        applicationService = new ApplicationService(
                mock(ApplicationRepository.class),
                mock(ApplicationStatusHistoryRepository.class),
                mock(CvVersionRepository.class),
                mock(ApplicationCvSnapshotRepository.class),
                mock(MatchResultRepository.class),
                mock(ProcessingJobService.class),
                mock(ApplicationStateMachine.class),
                jdbcClient,
                mock(ResourceOwnershipService.class)
        );
    }

    @Test
    @DisplayName("getJobRankings generates SQL with deterministic 3-tier tie-breaking: score DESC, applied_at ASC, id ASC")
    @SuppressWarnings("unchecked")
    void getJobRankings_sqlContainsDeterministicTieBreakers() {
        UUID jobId = UUID.randomUUID();

        JdbcClient.StatementSpec mockSpec = mock(JdbcClient.StatementSpec.class);
        JdbcClient.MappedQuerySpec<ApplicationRankingItem> mockQuerySpec = mock(JdbcClient.MappedQuerySpec.class);

        ArgumentCaptor<String> sqlCaptor = ArgumentCaptor.forClass(String.class);
        when(jdbcClient.sql(sqlCaptor.capture())).thenReturn(mockSpec);
        when(mockSpec.param(any())).thenReturn(mockSpec);
        when(mockSpec.query(any(RowMapper.class))).thenReturn(mockQuerySpec);
        when(mockQuerySpec.list()).thenReturn(List.of());

        applicationService.getJobRankings(jobId, null, null);

        String generatedSql = sqlCaptor.getValue();
        assertThat(generatedSql).contains("ORDER BY mr.overall_score DESC NULLS LAST, a.applied_at ASC, a.id ASC");
    }

    @Test
    @DisplayName("Deterministic ranking & RowMapper: assigns 1-based ranks and handles null scores")
    @SuppressWarnings("unchecked")
    void rankingOrdering_rowMapperAndRankAssignment() throws Exception {
        UUID jobId = UUID.randomUUID();
        UUID appId1 = UUID.fromString("00000000-0000-0000-0000-000000000001");
        UUID appId2 = UUID.fromString("00000000-0000-0000-0000-000000000002");
        Instant now = Instant.now();

        JdbcClient.StatementSpec mockSpec = mock(JdbcClient.StatementSpec.class);
        ArgumentCaptor<RowMapper<ApplicationRankingItem>> mapperCaptor = ArgumentCaptor.forClass(RowMapper.class);

        when(jdbcClient.sql(anyString())).thenReturn(mockSpec);
        when(mockSpec.param(any())).thenReturn(mockSpec);
        when(mockSpec.query(mapperCaptor.capture())).thenAnswer(invocation -> {
            RowMapper<ApplicationRankingItem> mapper = invocation.getArgument(0);

            // Row 1: High score 95
            java.sql.ResultSet rs1 = mock(java.sql.ResultSet.class);
            when(rs1.getObject("application_id", UUID.class)).thenReturn(appId1);
            when(rs1.getObject("candidate_id", UUID.class)).thenReturn(UUID.randomUUID());
            when(rs1.getString("candidate_name")).thenReturn("Alice");
            when(rs1.getString("stage")).thenReturn("applied");
            when(rs1.getObject("overall_score")).thenReturn(95);
            when(rs1.getInt("overall_score")).thenReturn(95);
            when(rs1.getTimestamp("applied_at")).thenReturn(java.sql.Timestamp.from(now.minusSeconds(100)));
            when(rs1.getString("breakdown")).thenReturn(
                    """
                    {"scoring_mode":"hybrid","scoring_source":"deterministic_rule_engine","provider":"deterministic","fallback_used":false,"algorithm_version":"baseline-rule-v1.0.0",
                     "semantic_source":"deterministic_sha256_synthetic",
                     "embedding_source":"deterministic_sha256_synthetic",
                     "embedding_model":"deterministic-sha256-1536d-v1","embedding_provider":"deterministic",
                     "embedding_fallback_used":false,"embedding_compatible":true,
                     "cv_embedding":{"model":"deterministic-sha256-1536d-v1","dimension":1536},
                     "job_embedding":{"model":"deterministic-sha256-1536d-v1","dimension":1536}}
                    """
            );

            // Row 2: Null score candidate
            java.sql.ResultSet rs2 = mock(java.sql.ResultSet.class);
            when(rs2.getObject("application_id", UUID.class)).thenReturn(appId2);
            when(rs2.getObject("candidate_id", UUID.class)).thenReturn(UUID.randomUUID());
            when(rs2.getString("candidate_name")).thenReturn("Bob");
            when(rs2.getString("stage")).thenReturn("screening");
            when(rs2.getObject("overall_score")).thenReturn(null);
            when(rs2.getTimestamp("applied_at")).thenReturn(null);

            ApplicationRankingItem item1 = mapper.mapRow(rs1, 0);
            ApplicationRankingItem item2 = mapper.mapRow(rs2, 1);

            JdbcClient.MappedQuerySpec<ApplicationRankingItem> querySpec = mock(JdbcClient.MappedQuerySpec.class);
            when(querySpec.list()).thenReturn(List.of(item1, item2));
            return querySpec;
        });

        var response = applicationService.getJobRankings(jobId, null, null);

        assertThat(response.getTotalCandidates()).isEqualTo(2);
        assertThat(response.getItems()).hasSize(2);

        ApplicationRankingItem item1 = response.getItems().get(0);
        assertThat(item1.getRanking()).isEqualTo(1);
        assertThat(item1.getApplicationId()).isEqualTo(appId1);
        assertThat(item1.getCandidateName()).isEqualTo("Alice");
        assertThat(item1.getOverallScore()).isEqualTo(95);
        assertThat(item1.getScoringMode()).isEqualTo("hybrid");
        assertThat(item1.getScoringSource()).isEqualTo("deterministic_rule_engine");
        assertThat(item1.getProvider()).isEqualTo("deterministic");
        assertThat(item1.getFallbackUsed()).isFalse();
        assertThat(item1.getAlgorithmVersion()).isEqualTo("baseline-rule-v1.0.0");
        assertThat(item1.getSemanticSource()).isEqualTo("deterministic_sha256_synthetic");
        var json = new com.fasterxml.jackson.databind.ObjectMapper().findAndRegisterModules().valueToTree(item1);
        assertThat(json.path("embeddingSource").asText()).isEqualTo("deterministic_sha256_synthetic");
        assertThat(json.path("embeddingModel").asText()).isEqualTo("deterministic-sha256-1536d-v1");
        assertThat(json.path("embeddingProvider").asText()).isEqualTo("deterministic");
        assertThat(json.path("embeddingFallbackUsed").isBoolean()).isTrue();
        assertThat(json.path("embeddingFallbackUsed").asBoolean()).isFalse();
        assertThat(json.path("embeddingCompatible").asBoolean()).isTrue();
        assertThat(json.path("cvEmbedding").path("dimension").asInt()).isEqualTo(1536);
        assertThat(json.path("jobEmbedding").path("dimension").asInt()).isEqualTo(1536);

        ApplicationRankingItem item2 = response.getItems().get(1);
        assertThat(item2.getRanking()).isEqualTo(2);
        assertThat(item2.getApplicationId()).isEqualTo(appId2);
        assertThat(item2.getCandidateName()).isEqualTo("Bob");
        assertThat(item2.getOverallScore()).isNull();
        assertThat(item2.getAppliedAt()).isNull();
        assertThat(item2.getScoringMode()).isNull();
        assertThat(item2.getFallbackUsed()).isNull();
    }

    @Test
    @DisplayName("getJobRankings degrades gracefully on legacy, null, or malformed breakdown JSON")
    @SuppressWarnings("unchecked")
    void getJobRankings_handlesLegacyNullAndMalformedBreakdownGracefully() throws Exception {
        UUID jobId = UUID.randomUUID();

        JdbcClient.StatementSpec mockSpec = mock(JdbcClient.StatementSpec.class);
        ArgumentCaptor<RowMapper<ApplicationRankingItem>> mapperCaptor = ArgumentCaptor.forClass(RowMapper.class);

        when(jdbcClient.sql(anyString())).thenReturn(mockSpec);
        when(mockSpec.param(any())).thenReturn(mockSpec);
        when(mockSpec.query(mapperCaptor.capture())).thenAnswer(invocation -> {
            RowMapper<ApplicationRankingItem> mapper = invocation.getArgument(0);

            java.sql.ResultSet rsLegacy = mock(java.sql.ResultSet.class);
            when(rsLegacy.getObject("application_id", UUID.class)).thenReturn(UUID.randomUUID());
            when(rsLegacy.getObject("candidate_id", UUID.class)).thenReturn(UUID.randomUUID());
            when(rsLegacy.getString("candidate_name")).thenReturn("Legacy");
            when(rsLegacy.getString("stage")).thenReturn("new");
            when(rsLegacy.getObject("overall_score")).thenReturn(70);
            when(rsLegacy.getInt("overall_score")).thenReturn(70);
            when(rsLegacy.getString("breakdown")).thenReturn("{\"requiredSkills\":[\"Java\"]}");

            java.sql.ResultSet rsNull = mock(java.sql.ResultSet.class);
            when(rsNull.getObject("application_id", UUID.class)).thenReturn(UUID.randomUUID());
            when(rsNull.getObject("candidate_id", UUID.class)).thenReturn(UUID.randomUUID());
            when(rsNull.getString("candidate_name")).thenReturn("NullJson");
            when(rsNull.getString("stage")).thenReturn("new");
            when(rsNull.getObject("overall_score")).thenReturn(60);
            when(rsNull.getInt("overall_score")).thenReturn(60);
            when(rsNull.getString("breakdown")).thenReturn(null);

            java.sql.ResultSet rsMalformed = mock(java.sql.ResultSet.class);
            when(rsMalformed.getObject("application_id", UUID.class)).thenReturn(UUID.randomUUID());
            when(rsMalformed.getObject("candidate_id", UUID.class)).thenReturn(UUID.randomUUID());
            when(rsMalformed.getString("candidate_name")).thenReturn("Malformed");
            when(rsMalformed.getString("stage")).thenReturn("new");
            when(rsMalformed.getObject("overall_score")).thenReturn(50);
            when(rsMalformed.getInt("overall_score")).thenReturn(50);
            when(rsMalformed.getString("breakdown")).thenReturn("{bad-json");

            java.sql.ResultSet rsLiteralNull = mock(java.sql.ResultSet.class);
            when(rsLiteralNull.getObject("application_id", UUID.class)).thenReturn(UUID.randomUUID());
            when(rsLiteralNull.getObject("candidate_id", UUID.class)).thenReturn(UUID.randomUUID());
            when(rsLiteralNull.getString("candidate_name")).thenReturn("LiteralNull");
            when(rsLiteralNull.getString("stage")).thenReturn("new");
            when(rsLiteralNull.getObject("overall_score")).thenReturn(40);
            when(rsLiteralNull.getInt("overall_score")).thenReturn(40);
            when(rsLiteralNull.getString("breakdown")).thenReturn("null");

            ApplicationRankingItem itemLegacy = mapper.mapRow(rsLegacy, 0);
            ApplicationRankingItem itemNull = mapper.mapRow(rsNull, 1);
            ApplicationRankingItem itemMalformed = mapper.mapRow(rsMalformed, 2);
            ApplicationRankingItem itemLiteralNull = mapper.mapRow(rsLiteralNull, 3);

            JdbcClient.MappedQuerySpec<ApplicationRankingItem> querySpec = mock(JdbcClient.MappedQuerySpec.class);
            when(querySpec.list()).thenReturn(List.of(itemLegacy, itemNull, itemMalformed, itemLiteralNull));
            return querySpec;
        });

        var response = applicationService.getJobRankings(jobId, null, null);
        assertThat(response.getItems()).hasSize(4);
        for (ApplicationRankingItem item : response.getItems()) {
            assertThat(item.getScoringMode()).isNull();
            assertThat(item.getProvider()).isNull();
            assertThat(item.getFallbackUsed()).isNull();
            assertThat(item.getSemanticSource()).isNull();
        }
    }
}
