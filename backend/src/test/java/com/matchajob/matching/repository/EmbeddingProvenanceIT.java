package com.matchajob.matching.repository;

import com.matchajob.MatchaJobApplication;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.context.ActiveProfiles;

import java.util.Collections;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(classes = MatchaJobApplication.class)
@ActiveProfiles("test")
@Tag("integration")
class EmbeddingProvenanceIT {

    @Value("${spring.datasource.url}")
    private String datasourceUrl;

    @Value("${spring.datasource.username}")
    private String datasourceUsername;

    @Value("${spring.datasource.password}")
    private String datasourcePassword;

    @Test
    void migrationPreservesUnknownLegacyAndRepositoryRoundTripsBothEntityTypes() {
        String schema = "p608_prov_it_" + UUID.randomUUID().toString().replace("-", "");
        var adminDs = new DriverManagerDataSource(datasourceUrl, datasourceUsername, datasourcePassword);
        var adminJdbc = JdbcClient.create(adminDs);
        var schemaDs = new DriverManagerDataSource(
                withCurrentSchema(datasourceUrl, schema + ",public"),
                datasourceUsername,
                datasourcePassword
        );
        var jdbc = JdbcClient.create(schemaDs);

        try {
            adminJdbc.sql("CREATE SCHEMA IF NOT EXISTS " + schema).update();
            // Create the pre-V12 embeddings schema directly inside the isolated test schema so
            // V2__baseline_schema.sql (which queries information_schema for public) never collides with CI's public schema.
            jdbc.sql("""
                    CREATE TABLE embeddings (
                        id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                        entity_type     VARCHAR(30) NOT NULL CHECK (entity_type IN ('cv_version', 'job')),
                        entity_id       UUID NOT NULL,
                        chunk_index     INTEGER NOT NULL DEFAULT 0,
                        chunk_text      TEXT NOT NULL,
                        embedding       vector(1536) NOT NULL,
                        created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
                        CONSTRAINT uq_entity_chunk UNIQUE (entity_type, entity_id, chunk_index)
                    )
                    """).update();
            jdbc.sql("CREATE INDEX idx_embeddings_lookup ON embeddings(entity_type, entity_id)").update();
            jdbc.sql("CREATE INDEX idx_embeddings_hnsw ON embeddings USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)").update();

            UUID legacy = UUID.randomUUID();
            String vector = "[" + String.join(",", Collections.nCopies(1536, "0.1")) + "]";
            jdbc.sql("INSERT INTO embeddings(entity_type, entity_id, chunk_text, embedding) VALUES ('job', ?, 'legacy', ?::vector)")
                    .params(legacy, vector)
                    .update();

            Flyway.configure()
                    .dataSource(schemaDs)
                    .schemas(schema)
                    .defaultSchema(schema)
                    .createSchemas(false)
                    .baselineOnMigrate(true)
                    .baselineVersion("11")
                    .initSql("SET search_path TO " + schema + ", public")
                    .load()
                    .migrate();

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
            adminJdbc.sql("DROP SCHEMA IF EXISTS " + schema + " CASCADE").update();
        }
    }

    private static String withCurrentSchema(String baseUrl, String currentSchema) {
        String separator = baseUrl.contains("?") ? "&" : "?";
        return baseUrl + separator + "currentSchema=" + currentSchema;
    }
}
