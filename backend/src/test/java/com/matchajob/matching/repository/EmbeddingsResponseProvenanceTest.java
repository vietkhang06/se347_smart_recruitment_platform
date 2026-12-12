package com.matchajob.matching.repository;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.client.dto.EmbeddingsResponse;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class EmbeddingsResponseProvenanceTest {
    @Test void workerSnakeCaseMetadataSurvivesDeserialization() throws Exception {
        var response = new ObjectMapper().readValue("""
                {"model":"text-embedding-3-small","source":"external_model","provider":"openai",
                 "fallback_used":false,"dimension":1536,"vector_space":"openai:text-embedding-3-small:1536",
                 "embeddings":[[0.1]]}
                """, EmbeddingsResponse.class);
        assertThat(response.provenance()).isEqualTo(new EmbeddingProvenance("text-embedding-3-small",
                "external_model", "openai", false, 1536, "openai:text-embedding-3-small:1536"));
    }
    @Test void legacyResponseDoesNotInferProvenanceFromModel() throws Exception {
        var response = new ObjectMapper().readValue("{\"model\":\"text-embedding-3-small\",\"dimension\":1536}", EmbeddingsResponse.class);
        assertThat(response.provenance().source()).isNull();
        assertThat(response.provenance().fallbackUsed()).isNull();
        assertThat(response.provenance().vectorSpace()).isNull();
        assertThat(response.provenance().isCompatibleWith(response.provenance())).isFalse();
    }
}
