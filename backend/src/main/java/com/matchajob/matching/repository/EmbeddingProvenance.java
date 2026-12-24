package com.matchajob.matching.repository;

/** Persisted identity of the generator that actually produced a vector. Null fields are unknown. */
public record EmbeddingProvenance(String model, String source, String provider, Boolean fallbackUsed,
                                  Integer dimension, String vectorSpace) {
    public static EmbeddingProvenance unknown() {
        return new EmbeddingProvenance(null, null, null, null, null, null);
    }

    public boolean isCompatibleWith(EmbeddingProvenance other) {
        if (!known() || other == null || !other.known()
                || !source.equals(other.source) || !provider.equals(other.provider)
                || !dimension.equals(other.dimension) || !vectorSpace.equals(other.vectorSpace)) {
            return false;
        }
        if (model.equals(other.model)) return true;
        // This exact SHA-256 algorithm has the same space whether used normally or as fallback.
        return "deterministic_sha256".equals(source) && "deterministic".equals(provider)
                && "deterministic-sha256-1536d-v1".equals(vectorSpace) && dimension == 1536
                && deterministicModel(model) && deterministicModel(other.model);
    }

    private boolean known() {
        return present(model) && present(source) && present(provider) && present(vectorSpace)
                && (("external_model".equals(source) && ("openai".equals(provider) || "ollama".equals(provider))
                        && Boolean.FALSE.equals(fallbackUsed)
                        && (provider + ":" + model + ":" + dimension).equals(vectorSpace))
                    || ("deterministic_sha256".equals(source) && "deterministic".equals(provider)
                        && deterministicModel(model) && "deterministic-sha256-1536d-v1".equals(vectorSpace))
                    || ("java_stub".equals(source) && "java_stub".equals(provider)
                        && "java-stub-sha256-sine-1536d-v1".equals(model)
                        && "java-stub-sha256-sine-1536d-v1".equals(vectorSpace)
                        && Boolean.FALSE.equals(fallbackUsed)))
                && fallbackUsed != null && dimension != null && dimension == EmbeddingRepository.VECTOR_DIMENSION;
    }

    private static boolean present(String value) {
        return value != null && !value.isBlank() && !"unknown".equalsIgnoreCase(value);
    }

    private static boolean deterministicModel(String value) {
        return "deterministic-sha256-1536d-v1".equals(value)
                || "deterministic-sha256-1536d-v1-fallback".equals(value);
    }
}
