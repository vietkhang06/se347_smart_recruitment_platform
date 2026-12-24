package com.matchajob.matching.repository;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

@Repository
public class EmbeddingRepository {

    public static final int VECTOR_DIMENSION = 1536;

    private final JdbcClient jdbcClient;

    public EmbeddingRepository(JdbcClient jdbcClient) {
        this.jdbcClient = jdbcClient;
    }

    public void saveEmbedding(UUID id, String entityType, UUID entityId, int chunkIndex, String chunkText, List<Float> embedding) {
        saveEmbedding(id, entityType, entityId, chunkIndex, chunkText, embedding, EmbeddingProvenance.unknown());
    }

    public void saveEmbedding(UUID id, String entityType, UUID entityId, int chunkIndex, String chunkText,
                              List<Float> embedding, EmbeddingProvenance provenance) {
        validateEntityType(entityType);
        if (embedding == null || embedding.size() != VECTOR_DIMENSION) {
            int size = embedding == null ? 0 : embedding.size();
            throw new IllegalArgumentException("Embedding dimension must be exactly " + VECTOR_DIMENSION + ", got " + size);
        }
        String vectorString = "[" + embedding.stream().map(String::valueOf).collect(Collectors.joining(",")) + "]";

        EmbeddingProvenance p = provenance == null ? EmbeddingProvenance.unknown() : provenance;
        if (p.dimension() != null && p.dimension() != embedding.size()) {
            throw new IllegalArgumentException("Provenance dimension does not match embedding dimension");
        }
        jdbcClient.sql("""
            INSERT INTO embeddings (id, entity_type, entity_id, chunk_index, chunk_text, embedding, created_at,
                embedding_model, embedding_source, embedding_provider, embedding_fallback_used,
                embedding_dimension, embedding_vector_space)
            VALUES (?, ?, ?, ?, ?, ?::vector, now(), ?, ?, ?, ?, ?, ?)
            ON CONFLICT (entity_type, entity_id, chunk_index)
            DO UPDATE SET chunk_text = EXCLUDED.chunk_text, embedding = EXCLUDED.embedding,
                embedding_model = EXCLUDED.embedding_model, embedding_source = EXCLUDED.embedding_source,
                embedding_provider = EXCLUDED.embedding_provider, embedding_fallback_used = EXCLUDED.embedding_fallback_used,
                embedding_dimension = EXCLUDED.embedding_dimension, embedding_vector_space = EXCLUDED.embedding_vector_space
            """)
            .params(id, entityType, entityId, chunkIndex, chunkText, vectorString,
                    p.model(), p.source(), p.provider(), p.fallbackUsed(), p.dimension(), p.vectorSpace())
            .update();
    }

    public Optional<EmbeddingProvenance> findProvenance(String entityType, UUID entityId) {
        validateEntityType(entityType);
        return jdbcClient.sql("""
            SELECT embedding_model, embedding_source, embedding_provider, embedding_fallback_used,
                   embedding_dimension, embedding_vector_space
            FROM embeddings WHERE entity_type = ? AND entity_id = ?
            ORDER BY chunk_index ASC LIMIT 1
            """)
            .params(entityType, entityId)
            .query((rs, rowNum) -> new EmbeddingProvenance(rs.getString("embedding_model"),
                    rs.getString("embedding_source"), rs.getString("embedding_provider"),
                    rs.getObject("embedding_fallback_used", Boolean.class),
                    rs.getObject("embedding_dimension", Integer.class), rs.getString("embedding_vector_space")))
            .optional();
    }

    public boolean hasEmbedding(String entityType, UUID entityId) {
        validateEntityType(entityType);
        Integer count = jdbcClient.sql("""
            SELECT 1 FROM embeddings
            WHERE entity_type = ? AND entity_id = ?
            LIMIT 1
            """)
            .params(entityType, entityId)
            .query(Integer.class)
            .optional()
            .orElse(0);
        return count != null && count > 0;
    }

    public Optional<List<Float>> findEmbedding(String entityType, UUID entityId) {
        validateEntityType(entityType);
        return jdbcClient.sql("""
            SELECT embedding::text FROM embeddings
            WHERE entity_type = ? AND entity_id = ?
            ORDER BY chunk_index ASC
            LIMIT 1
            """)
            .params(entityType, entityId)
            .query((rs, rowNum) -> parseVector(rs.getString(1)))
            .optional();
    }

    public Optional<Double> calculateCosineDistance(String entityType1, UUID entityId1, String entityType2, UUID entityId2) {
        return findCompatibleSimilarity(entityType1, entityId1, entityType2, entityId2)
                .map(CompatibleSimilarity::distance);
    }

    public record CompatibleSimilarity(double distance, EmbeddingProvenance cvProvenance,
                                       EmbeddingProvenance jobProvenance) {}

    /** Distance and the exact generators of the selected pair come from one database snapshot. */
    public Optional<CompatibleSimilarity> findCompatibleSimilarity(String entityType1, UUID entityId1,
                                                                  String entityType2, UUID entityId2) {
        validateEntityType(entityType1);
        validateEntityType(entityType2);
        return jdbcClient.sql("""
            SELECT (e1.embedding <=> e2.embedding) AS distance,
                   e1.embedding_model AS cv_model, e1.embedding_source AS cv_source,
                   e1.embedding_provider AS cv_provider, e1.embedding_fallback_used AS cv_fallback_used,
                   e1.embedding_dimension AS cv_dimension, e1.embedding_vector_space AS cv_vector_space,
                   e2.embedding_model AS job_model, e2.embedding_source AS job_source,
                   e2.embedding_provider AS job_provider, e2.embedding_fallback_used AS job_fallback_used,
                   e2.embedding_dimension AS job_dimension, e2.embedding_vector_space AS job_vector_space
            FROM embeddings e1
            CROSS JOIN embeddings e2
            WHERE e1.entity_type = ? AND e1.entity_id = ?
              AND e2.entity_type = ? AND e2.entity_id = ?
              AND e1.embedding_dimension = 1536 AND e2.embedding_dimension = e1.embedding_dimension
              AND e1.embedding_dimension = vector_dims(e1.embedding)
              AND e2.embedding_dimension = vector_dims(e2.embedding)
              AND e1.embedding_source = e2.embedding_source
              AND e1.embedding_provider = e2.embedding_provider
              AND ((e1.embedding_source = 'external_model' AND e1.embedding_provider IN ('openai', 'ollama'))
                   OR (e1.embedding_source = 'deterministic_sha256' AND e1.embedding_provider = 'deterministic')
                   OR (e1.embedding_source = 'java_stub' AND e1.embedding_provider = 'java_stub'
                       AND e1.embedding_model = 'java-stub-sha256-sine-1536d-v1'
                       AND e1.embedding_vector_space = 'java-stub-sha256-sine-1536d-v1'
                       AND e1.embedding_fallback_used = FALSE))
              AND e1.embedding_fallback_used IS NOT NULL AND e2.embedding_fallback_used IS NOT NULL
              AND e1.embedding_vector_space = e2.embedding_vector_space
              AND trim(e1.embedding_vector_space) <> '' AND lower(e1.embedding_vector_space) <> 'unknown'
              AND trim(e1.embedding_model) <> '' AND lower(e1.embedding_model) <> 'unknown'
              AND trim(e2.embedding_model) <> '' AND lower(e2.embedding_model) <> 'unknown'
              AND (e1.embedding_model = e2.embedding_model
                   OR (e1.embedding_source = 'deterministic_sha256'
                       AND e1.embedding_vector_space = 'deterministic-sha256-1536d-v1'
                       AND e1.embedding_model IN ('deterministic-sha256-1536d-v1', 'deterministic-sha256-1536d-v1-fallback')
                       AND e2.embedding_model IN ('deterministic-sha256-1536d-v1', 'deterministic-sha256-1536d-v1-fallback')))
            ORDER BY e1.chunk_index ASC, e2.chunk_index ASC
            LIMIT 1
            """)
            .params(entityType1, entityId1, entityType2, entityId2)
            .query((rs, rowNum) -> new CompatibleSimilarity(rs.getDouble("distance"),
                    new EmbeddingProvenance(rs.getString("cv_model"), rs.getString("cv_source"),
                            rs.getString("cv_provider"), rs.getObject("cv_fallback_used", Boolean.class),
                            rs.getObject("cv_dimension", Integer.class), rs.getString("cv_vector_space")),
                    new EmbeddingProvenance(rs.getString("job_model"), rs.getString("job_source"),
                            rs.getString("job_provider"), rs.getObject("job_fallback_used", Boolean.class),
                            rs.getObject("job_dimension", Integer.class), rs.getString("job_vector_space"))))
            .optional();
    }

    public int deleteEmbedding(String entityType, UUID entityId) {
        validateEntityType(entityType);
        return jdbcClient.sql("""
            DELETE FROM embeddings
            WHERE entity_type = ? AND entity_id = ?
            """)
            .params(entityType, entityId)
            .update();
    }

    public record EntitySimilarity(UUID entityId, double similarityScore, double cosineDistance) {}

    public List<EntitySimilarity> findSimilarEntitiesWithScore(String entityType, List<Float> queryEmbedding, int limit) {
        validateEntityType(entityType);
        if (queryEmbedding == null || queryEmbedding.size() != VECTOR_DIMENSION) {
            int size = queryEmbedding == null ? 0 : queryEmbedding.size();
            throw new IllegalArgumentException("Embedding dimension must be exactly " + VECTOR_DIMENSION + ", got " + size);
        }
        String vectorString = "[" + queryEmbedding.stream().map(String::valueOf).collect(Collectors.joining(",")) + "]";

        return jdbcClient.sql("""
            SELECT entity_id, (embedding <=> ?::vector) AS distance
            FROM embeddings
            WHERE entity_type = ?
            ORDER BY embedding <=> ?::vector
            LIMIT ?
            """)
            .params(vectorString, entityType, vectorString, limit)
            .query((rs, rowNum) -> {
                UUID entityId = rs.getObject("entity_id", UUID.class);
                double distance = rs.getDouble("distance");
                double similarityScore = normalizeCosineDistance(distance);
                return new EntitySimilarity(entityId, similarityScore, distance);
            })
            .list();
    }

    public List<UUID> findSimilarEntities(String entityType, List<Float> queryEmbedding, int limit) {
        return findSimilarEntitiesWithScore(entityType, queryEmbedding, limit).stream()
                .map(EntitySimilarity::entityId)
                .toList();
    }

    /**
     * Normalizes pgvector cosine distance [0, 2] to a percentage score in [0.0, 100.0].
     * Mapping formula: clamp(1.0 - distance / 2.0, 0.0, 1.0) * 100.0.
     * Distance 0.0 (identical vectors) -> 100.0
     * Distance 1.0 (orthogonal vectors) -> 50.0
     * Distance 2.0 (diametrically opposite) -> 0.0
     */
    public static double normalizeCosineDistance(Double distance) {
        if (distance == null || Double.isNaN(distance) || Double.isInfinite(distance)) {
            return 0.0;
        }
        double normalized = 1.0 - (distance / 2.0);
        double clamped = Math.max(0.0, Math.min(1.0, normalized));
        return Math.round(clamped * 1000.0) / 10.0;
    }

    /**
     * Calculates cosine distance between two dense vectors in memory.
     * Returns a distance in [0.0, 2.0] where distance = 1.0 - cosine_similarity.
     */
    public static double computeCosineDistance(List<Float> v1, List<Float> v2) {
        if (v1 == null || v2 == null || v1.size() != v2.size() || v1.isEmpty()) {
            throw new IllegalArgumentException("Vectors must be non-null and have equal non-zero dimension");
        }
        double dot = 0.0;
        double norm1 = 0.0;
        double norm2 = 0.0;
        for (int i = 0; i < v1.size(); i++) {
            float a = v1.get(i);
            float b = v2.get(i);
            dot += a * b;
            norm1 += a * a;
            norm2 += b * b;
        }
        if (norm1 <= 0.0 || norm2 <= 0.0) return 2.0;
        double cosine = dot / (Math.sqrt(norm1) * Math.sqrt(norm2));
        cosine = Math.max(-1.0, Math.min(1.0, cosine));
        return 1.0 - cosine;
    }

    public static List<Float> parseVector(String vectorText) {
        if (vectorText == null || vectorText.isBlank()) return List.of();
        String cleaned = vectorText.trim();
        if (cleaned.startsWith("[") && cleaned.endsWith("]")) {
            cleaned = cleaned.substring(1, cleaned.length() - 1);
        }
        if (cleaned.isBlank()) return List.of();
        String[] parts = cleaned.split(",");
        List<Float> result = new ArrayList<>(parts.length);
        for (String p : parts) {
            result.add(Float.parseFloat(p.trim()));
        }
        return result;
    }

    private void validateEntityType(String entityType) {
        if (!"cv_version".equals(entityType) && !"job".equals(entityType)) {
            throw new IllegalArgumentException("Unsupported entity_type: " + entityType + ". Allowed: 'cv_version', 'job'");
        }
    }
}
