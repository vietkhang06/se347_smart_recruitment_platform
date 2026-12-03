-- ============================================================================
-- V9: Password Reset Tokens & Employer Billing / Subscriptions
-- ============================================================================

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  VARCHAR(64) NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ NOT NULL,
    used_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user
    ON password_reset_tokens(user_id);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires
    ON password_reset_tokens(expires_at);

-- ============================================================================
-- Company Subscriptions (default Starter when no row exists or expired)
-- ============================================================================
CREATE TABLE IF NOT EXISTS company_subscriptions (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id           UUID NOT NULL UNIQUE REFERENCES companies(id) ON DELETE CASCADE,
    plan_code            VARCHAR(20) NOT NULL DEFAULT 'starter'
                             CHECK (plan_code IN ('starter', 'growth', 'scale')),
    status               VARCHAR(30) NOT NULL DEFAULT 'active'
                             CHECK (status IN ('active', 'cancelled_at_period_end', 'expired')),
    auto_renew           BOOLEAN NOT NULL DEFAULT FALSE,
    billing_cycle        VARCHAR(20) NOT NULL DEFAULT 'monthly'
                             CHECK (billing_cycle IN ('monthly', 'yearly')),
    current_period_start TIMESTAMPTZ,
    current_period_end   TIMESTAMPTZ,
    cancelled_at         TIMESTAMPTZ,
    cancel_reason        VARCHAR(255),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_company_subscriptions_company
    ON company_subscriptions(company_id);

-- ============================================================================
-- Billing Invoices (real paid upgrade records per company)
-- ============================================================================
CREATE TABLE IF NOT EXISTS billing_invoices (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_code   VARCHAR(40) NOT NULL UNIQUE,
    company_id     UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    plan_code      VARCHAR(20) NOT NULL
                       CHECK (plan_code IN ('starter', 'growth', 'scale')),
    plan_name      VARCHAR(60) NOT NULL,
    billing_cycle  VARCHAR(20) NOT NULL DEFAULT 'monthly'
                       CHECK (billing_cycle IN ('monthly', 'yearly')),
    amount_vnd     BIGINT NOT NULL DEFAULT 0 CHECK (amount_vnd >= 0),
    payment_method VARCHAR(30) NOT NULL DEFAULT 'qr'
                       CHECK (payment_method IN ('qr', 'card', 'invoice')),
    status         VARCHAR(20) NOT NULL DEFAULT 'paid'
                       CHECK (status IN ('paid', 'pending', 'void')),
    period_start   TIMESTAMPTZ,
    period_end     TIMESTAMPTZ,
    issued_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_billing_invoices_company_issued
    ON billing_invoices(company_id, issued_at DESC);
