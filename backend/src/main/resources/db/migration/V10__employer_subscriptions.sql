-- ============================================================================
-- V10: Employer Subscriptions (dedicated table avoiding legacy V2 schema clash)
-- ============================================================================

CREATE TABLE IF NOT EXISTS employer_subscriptions (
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

CREATE INDEX IF NOT EXISTS idx_employer_subscriptions_company
    ON employer_subscriptions(company_id);
