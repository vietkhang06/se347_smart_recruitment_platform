package com.matchajob.matching.repository;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import java.util.Collections;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;

/** Uses a dedicated disposable pgvector database, never the application's database. */
class EmbeddingProvenanceIT {
    @Test void migrationPreservesUnknownLegacyAndRepositoryRoundTripsBothEntityTypes() {
        var ds = new DriverManagerDataSource(System.getProperty("provenance.test.url", "jdbc:postgresql://localhost:55439/provenance"),
                "provenance_test", "provenance_test");
        var jdbc = JdbcClient.create(ds);
        var schema = "provenance_" + UUID.randomUUID().toString().replace("-", "");
        try {
            Flyway.configure().dataSource(ds).schemas(schema).defaultSchema(schema).target("11").load().migrate();
            ds.setUrl(System.getProperty("provenance.test.url", "jdbc:postgresql://localhost:55439/provenance") + "?currentSchema=" + schema + ",public");
            UUID legacy = UUID.randomUUID();
            String vector = "[" + String.join(",", Collections.nCopies(1536, "0.1")) + "]";
            jdbc.sql("INSERT INTO embeddings(entity_type, entity_id, chunk_text, embedding) VALUES ('job', ?, 'legacy', ?::vector)")
                    .params(legacy, vector).update();
            Flyway.configure().dataSource(ds).schemas(schema).defaultSchema(schema).load().migrate();
            var repository = new EmbeddingRepository(jdbc);
            assertThat(repository.findProvenance("job", legacy)).contains(EmbeddingProvenance.unknown());
            assertThat(repository.findProvenance("job", UUID.randomUUID())).isEmpty();
            var p = new EmbeddingProvenance("text-embedding-3-small", "external_model", "openai", false, 1536, "openai:text-embedding-3-small:1536");
            UUID cv = UUID.randomUUID();
            UUID job = UUID.randomUUID();
            var values = Collections.nCopies(1536, 0.1f);
            repository.saveEmbedding(UUID.randomUUID(), "cv_version", cv, 0, "CV", values, p);
            repository.saveEmbedding(UUID.randomUUID(), "job", job, 0, "JD", values, p);
            assertThat(repository.findProvenance("cv_version", cv)).contains(p);
            assertThat(repository.findProvenance("job", job)).contains(p);
            assertThat(repository.calculateCosineDistance("cv_version", cv, "job", job)).isPresent();
            var externalPair = repository.findCompatibleSimilarity("cv_version", cv, "job", job).orElseThrow();
            assertThat(externalPair.cvProvenance()).isEqualTo(p);
            assertThat(externalPair.jobProvenance()).isEqualTo(p);
            var normal = new EmbeddingProvenance("deterministic-sha256-1536d-v1", "deterministic_sha256", "deterministic", false, 1536, "deterministic-sha256-1536d-v1");
            var fallback = new EmbeddingProvenance(normal.model() + "-fallback", normal.source(), normal.provider(), true, 1536, normal.vectorSpace());
            repository.saveEmbedding(UUID.randomUUID(), "job", job, 0, "JD", values, fallback);
            assertThat(repository.findProvenance("job", job)).contains(fallback);
            assertThat(repository.calculateCosineDistance("cv_version", cv, "job", job)).isEmpty();
            repository.saveEmbedding(UUID.randomUUID(), "cv_version", cv, 0, "CV", values, normal);
            assertThat(repository.calculateCosineDistance("cv_version", cv, "job", job)).isPresent();
            var syntheticPair = repository.findCompatibleSimilarity("cv_version", cv, "job", job).orElseThrow();
            assertThat(syntheticPair.cvProvenance()).isEqualTo(normal);
            assertThat(syntheticPair.jobProvenance()).isEqualTo(fallback);
            jdbc.sql("UPDATE embeddings SET embedding_dimension = 512 WHERE entity_id = ?").param(job).update();
            assertThat(repository.calculateCosineDistance("cv_version", cv, "job", job)).isEmpty();
            repository.saveEmbedding(UUID.randomUUID(), "job", job, 0, "legacy replacement", values);
            assertThat(repository.findProvenance("job", job)).contains(EmbeddingProvenance.unknown());
            assertThat(repository.calculateCosineDistance("cv_version", cv, "job", job)).isEmpty();
        } finally {
            jdbc.sql("DROP SCHEMA IF EXISTS " + schema + " CASCADE").update();
        }
    }
}
