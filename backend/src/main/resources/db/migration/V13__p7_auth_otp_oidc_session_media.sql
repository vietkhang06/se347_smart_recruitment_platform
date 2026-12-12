-- ============================================================================
-- V13: P7-11 (Email Verification OTP), P7-12 (Session token_version),
--      P7-13 (Google OAuth/OIDC), P7-18 (Media Assets & Binding)
-- ============================================================================

-- 1. Extend users with session revocation, Google OIDC identity, and avatar media binding
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS google_sub VARCHAR(255),
    ADD COLUMN IF NOT EXISTS auth_provider VARCHAR(30) NOT NULL DEFAULT 'local';

ALTER TABLE users DROP CONSTRAINT IF EXISTS chk_users_auth_provider;
ALTER TABLE users ADD CONSTRAINT chk_users_auth_provider
    CHECK (auth_provider IN ('local', 'google', 'hybrid'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_google_sub
    ON users (google_sub)
    WHERE google_sub IS NOT NULL;

-- 2. Email Verification OTPs (SHA-256 hashed, TTL, cooldown, single-use)
CREATE TABLE IF NOT EXISTS email_verification_otps (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email           VARCHAR(255) NOT NULL,
    otp_hash        VARCHAR(64)  NOT NULL,
    expires_at      TIMESTAMPTZ  NOT NULL,
    used_at         TIMESTAMPTZ,
    invalidated_at  TIMESTAMPTZ,
    attempt_count   INTEGER      NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_otps_user_created
    ON email_verification_otps (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_otps_email_created
    ON email_verification_otps (email, created_at DESC);

-- 3. Media Assets for User Avatar & Company Logo / Cover binding
CREATE TABLE IF NOT EXISTS media_assets (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id   UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    company_id      UUID         REFERENCES companies(id) ON DELETE CASCADE,
    media_type      VARCHAR(30)  NOT NULL
                        CHECK (media_type IN ('user_avatar', 'company_logo', 'company_cover')),
    storage_key     VARCHAR(500) NOT NULL,
    public_url      VARCHAR(500) NOT NULL,
    mime_type       VARCHAR(100) NOT NULL,
    file_size_bytes BIGINT       NOT NULL CHECK (file_size_bytes > 0),
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    deleted_at      TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_media_assets_owner
    ON media_assets (owner_user_id) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_media_assets_company
    ON media_assets (company_id) WHERE deleted_at IS NULL;

-- 4. Nullable media_id references on users & companies
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS avatar_media_id UUID REFERENCES media_assets(id) ON DELETE SET NULL;

ALTER TABLE companies
    ADD COLUMN IF NOT EXISTS logo_media_id UUID REFERENCES media_assets(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS cover_media_id UUID REFERENCES media_assets(id) ON DELETE SET NULL;
