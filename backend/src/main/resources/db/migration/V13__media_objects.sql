CREATE TABLE media_objects (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL REFERENCES users(id),
    purpose VARCHAR(20) NOT NULL CHECK (purpose IN ('avatar','company_logo','company_cover')),
    object_key VARCHAR(250) NOT NULL UNIQUE,
    mime_type VARCHAR(30) NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
    size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
    sha256_hash CHAR(64) NOT NULL,
    width INTEGER NOT NULL CHECK (width > 0),
    height INTEGER NOT NULL CHECK (height > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ
);
CREATE INDEX idx_media_owner_created ON media_objects(owner_id, created_at DESC);
