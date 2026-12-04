package com.matchajob.client.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.matchajob.matching.repository.EmbeddingProvenance;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class EmbeddingsResponse {
    private List<List<Float>> embeddings;
    private Integer dimension;
    private String model;
    private String source;
    private String provider;
    @JsonProperty("fallback_used")
    private Boolean fallbackUsed;
    @JsonProperty("vector_space")
    private String vectorSpace;

    public EmbeddingProvenance provenance() {
        return new EmbeddingProvenance(model, source, provider, fallbackUsed, dimension, vectorSpace);
    }

    // Preserve callers of the original response constructor; absent metadata stays unknown.
    public EmbeddingsResponse(List<List<Float>> embeddings, Integer dimension, String model) {
        this(embeddings, dimension, model, null, null, null, null);
    }
}
