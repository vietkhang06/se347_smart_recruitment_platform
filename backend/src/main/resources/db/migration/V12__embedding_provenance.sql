-- Provenance belongs to the stored vector, never to today's provider configuration.
-- Nullable with no defaults/backfill: historical vectors have unknown provenance.
ALTER TABLE embeddings
    ADD COLUMN embedding_model TEXT,
    ADD COLUMN embedding_source TEXT,
    ADD COLUMN embedding_provider TEXT,
    ADD COLUMN embedding_fallback_used BOOLEAN,
    ADD COLUMN embedding_dimension INTEGER,
    ADD COLUMN embedding_vector_space TEXT;

COMMENT ON COLUMN embeddings.embedding_model IS 'Actual generator model identity; NULL for legacy/unknown vectors';
COMMENT ON COLUMN embeddings.embedding_vector_space IS 'Versioned algorithm/provider/model space, shared only by compatible vectors';
