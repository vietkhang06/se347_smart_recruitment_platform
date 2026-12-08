package com.matchajob.application.dto;

import lombok.*;

import java.time.Instant;
import java.util.UUID;

/**
 * Response DTO for a single item in the job application ranking list.
 */
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ApplicationRankingItem {

    private int ranking;
    private UUID applicationId;
    private UUID candidateId;
    private String candidateName;
    private String stage;
    private Integer overallScore;
    private Integer skillsScore;
    private Integer experienceScore;
    private Integer rankingScore;
    private String rankingScoreBasis;
    private String provenanceTier;
    private Integer ruleScore;
    private Boolean isLegacy;
    private String rationale;
    private Instant appliedAt;
    private String scoringMode;
    private String scoringSource;
    private String provider;
    private Boolean fallbackUsed;
    private String algorithmVersion;
    private String semanticSource;
    private String embeddingSource;
    private String embeddingModel;
    private String embeddingProvider;
    private Boolean embeddingFallbackUsed;
    private Boolean embeddingCompatible;
    private java.util.Map<String, Object> cvEmbedding;
    private java.util.Map<String, Object> jobEmbedding;
}
