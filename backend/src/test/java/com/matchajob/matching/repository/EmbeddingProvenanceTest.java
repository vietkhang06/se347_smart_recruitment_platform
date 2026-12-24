package com.matchajob.matching.repository;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class EmbeddingProvenanceTest {
    @Test void ollamaRequiresTheSameProviderAndVectorSpace() {
        var bge = new EmbeddingProvenance("bge-m3:latest", "external_model", "ollama",
                false, 1536, "ollama:bge-m3:latest:1536");
        assertThat(bge.isCompatibleWith(bge)).isTrue();
        var wrong = new EmbeddingProvenance(bge.model(), "external_model", "openai",
                false, 1536, bge.vectorSpace());
        assertThat(bge.isCompatibleWith(wrong)).isFalse();
        assertThat(wrong.isCompatibleWith(wrong)).isFalse();
    }

    @Test void javaStubOnlyRecognizesItsExactVersionedIdentity() {
        var stub = new EmbeddingProvenance("java-stub-sha256-sine-1536d-v1", "java_stub", "java_stub",
                false, 1536, "java-stub-sha256-sine-1536d-v1");
        assertThat(stub.isCompatibleWith(stub)).isTrue();
        var python = new EmbeddingProvenance("deterministic-sha256-1536d-v1", "deterministic_sha256",
                "deterministic", false, 1536, "deterministic-sha256-1536d-v1");
        var external = new EmbeddingProvenance(stub.model(), "external_model", "openai", false, 1536, stub.vectorSpace());
        assertThat(stub.isCompatibleWith(python)).isFalse();
        assertThat(python.isCompatibleWith(stub)).isFalse();
        assertThat(stub.isCompatibleWith(external)).isFalse();
        assertThat(external.isCompatibleWith(stub)).isFalse();
        for (var invalid : java.util.List.of(
                new EmbeddingProvenance("stub-deterministic", "java_stub", "java_stub", false, 1536, stub.vectorSpace()),
                new EmbeddingProvenance(stub.model(), "java_stub", "java_stub", false, 1536, python.vectorSpace()),
                new EmbeddingProvenance(stub.model(), "java_stub", "openai", false, 1536, stub.vectorSpace()),
                new EmbeddingProvenance(stub.model(), "java_stub", "java_stub", false, 512, stub.vectorSpace()),
                new EmbeddingProvenance(stub.model(), "java_stub", "java_stub", true, 1536, stub.vectorSpace()))) {
            assertThat(invalid.isCompatibleWith(invalid)).isFalse();
        }
    }

    @Test void unknownNeverPermitsComparison() {
        assertThat(EmbeddingProvenance.unknown().isCompatibleWith(EmbeddingProvenance.unknown())).isFalse();
        var unsupported = new EmbeddingProvenance("m", "unrecognized", "openai", false, 1536, "space");
        assertThat(unsupported.isCompatibleWith(unsupported)).isFalse();
    }
    @Test void externalRequiresIdenticalKnownIdentityDimensionAndSpace() {
        var p = new EmbeddingProvenance("model", "external_model", "openai", false, 1536, "openai:model:1536");
        assertThat(p.isCompatibleWith(p)).isTrue();
        var mislabeled = new EmbeddingProvenance("model", "external_model", "openai", false, 1536, "openai:other:1536");
        assertThat(mislabeled.isCompatibleWith(mislabeled)).isFalse();
        var falselyExternalFallback = new EmbeddingProvenance(p.model(), p.source(), p.provider(), true, 1536, p.vectorSpace());
        assertThat(falselyExternalFallback.isCompatibleWith(falselyExternalFallback)).isFalse();
        var wrongDimension = new EmbeddingProvenance("model", "external_model", "openai", false, 512, "space");
        assertThat(wrongDimension.isCompatibleWith(wrongDimension)).isFalse();
        assertThat(p.isCompatibleWith(null)).isFalse();
        assertThat(p.isCompatibleWith(new EmbeddingProvenance("other", p.source(), p.provider(), false, 1536, p.vectorSpace()))).isFalse();
        assertThat(p.isCompatibleWith(new EmbeddingProvenance(p.model(), p.source(), p.provider(), false, 512, p.vectorSpace()))).isFalse();
        assertThat(p.isCompatibleWith(new EmbeddingProvenance(p.model(), p.source(), "other", false, 1536, p.vectorSpace()))).isFalse();
        assertThat(p.isCompatibleWith(new EmbeddingProvenance(p.model(), p.source(), p.provider(), false, 1536, "other"))).isFalse();
        assertThat(p.isCompatibleWith(new EmbeddingProvenance(p.model(), null, p.provider(), false, 1536, p.vectorSpace()))).isFalse();
        assertThat(p.isCompatibleWith(new EmbeddingProvenance(p.model(), p.source(), p.provider(), null, 1536, p.vectorSpace()))).isFalse();
    }
    @Test void deterministicNormalAndFallbackShareOnlyTheirExactAlgorithmSpace() {
        var p = new EmbeddingProvenance("deterministic-sha256-1536d-v1", "deterministic_sha256", "deterministic", false, 1536, "deterministic-sha256-1536d-v1");
        var fallback = new EmbeddingProvenance(p.model() + "-fallback", p.source(), p.provider(), true, 1536, p.vectorSpace());
        assertThat(p.isCompatibleWith(fallback)).isTrue();
        assertThat(fallback.isCompatibleWith(p)).isTrue();
        assertThat(p.isCompatibleWith(new EmbeddingProvenance("unrelated", p.source(), p.provider(), true, 1536, p.vectorSpace()))).isFalse();
        assertThat(p.isCompatibleWith(new EmbeddingProvenance(p.model(), "external_model", "openai", false, 1536, p.vectorSpace()))).isFalse();
    }
}
