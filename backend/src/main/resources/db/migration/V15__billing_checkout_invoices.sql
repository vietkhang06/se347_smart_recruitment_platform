CREATE SEQUENCE IF NOT EXISTS billing_order_code_seq START WITH 700000000000;

ALTER TABLE billing_plans
    ADD COLUMN IF NOT EXISTS currency VARCHAR(3) NOT NULL DEFAULT 'VND';

INSERT INTO billing_plans (id, name, price, period, quota, features, is_active, sort_order)
VALUES
    ('10000000-0000-0000-0000-000000000001', 'Starter', 0, 'month', 2,
     '["2 tin đang hoạt động","30 hồ sơ/tháng","1 thành viên"]'::jsonb, TRUE, 1),
    ('10000000-0000-0000-0000-000000000002', 'Growth', 1490000, 'month', 15,
     '["15 tin đang hoạt động","500 hồ sơ/tháng","5 thành viên","Báo cáo nâng cao"]'::jsonb, TRUE, 2),
    ('10000000-0000-0000-0000-000000000003', 'Scale', 4990000, 'month', 999,
     '["Không giới hạn tin","Kho ứng viên mở rộng","Phân quyền nâng cao","Hỗ trợ ưu tiên"]'::jsonb, TRUE, 3),
    ('10000000-0000-0000-0000-000000000004', 'Growth', 14304000, 'year', 15,
     '["15 tin đang hoạt động","500 hồ sơ/tháng","5 thành viên","Báo cáo nâng cao"]'::jsonb, TRUE, 4),
    ('10000000-0000-0000-0000-000000000005', 'Scale', 47904000, 'year', 999,
     '["Không giới hạn tin","Kho ứng viên mở rộng","Phân quyền nâng cao","Hỗ trợ ưu tiên"]'::jsonb, TRUE, 5)
ON CONFLICT (id) DO NOTHING;

WITH ranked AS (
    SELECT id, ROW_NUMBER() OVER (
        PARTITION BY company_id ORDER BY started_at DESC, created_at DESC, id DESC
    ) AS position
    FROM company_subscriptions
    WHERE status = 'active'
)
UPDATE company_subscriptions subscription
SET status = 'expired', updated_at = now()
FROM ranked
WHERE subscription.id = ranked.id
  AND ranked.position > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_company_active_subscription
    ON company_subscriptions (company_id)
    WHERE status = 'active';

INSERT INTO company_subscriptions (company_id, plan_id, status, started_at, expires_at, jobs_used)
SELECT company.id,
       CASE
           WHEN (SELECT COUNT(*)
                 FROM jobs
                 WHERE jobs.company_id = company.id
                   AND jobs.deleted_at IS NULL
                   AND LOWER(jobs.status) = 'active') > 2
               THEN '10000000-0000-0000-0000-000000000003'::UUID
           ELSE '10000000-0000-0000-0000-000000000001'::UUID
       END,
       'active',
       now(),
       CASE
           WHEN (SELECT COUNT(*)
                 FROM jobs
                 WHERE jobs.company_id = company.id
                   AND jobs.deleted_at IS NULL
                   AND LOWER(jobs.status) = 'active') > 2
               THEN now() + INTERVAL '30 days'
           ELSE NULL
       END,
       (SELECT COUNT(*)::INTEGER
        FROM jobs
        WHERE jobs.company_id = company.id
          AND jobs.deleted_at IS NULL
          AND LOWER(jobs.status) = 'active')
FROM companies company
WHERE company.deleted_at IS NULL
  AND NOT EXISTS (
      SELECT 1
      FROM company_subscriptions subscription
      WHERE subscription.company_id = company.id
        AND subscription.status = 'active'
  );

UPDATE company_subscriptions subscription
SET jobs_used = (
    SELECT COUNT(*)::INTEGER
    FROM jobs
    WHERE jobs.company_id = subscription.company_id
      AND jobs.deleted_at IS NULL
      AND LOWER(jobs.status) = 'active'
)
WHERE subscription.status = 'active';

CREATE TABLE billing_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    plan_id UUID NOT NULL REFERENCES billing_plans(id) ON DELETE RESTRICT,
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    order_code BIGINT NOT NULL UNIQUE,
    idempotency_key VARCHAR(100) NOT NULL,
    amount BIGINT NOT NULL CHECK (amount > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'paid', 'failed', 'cancelled')),
    checkout_url TEXT,
    payment_link_id VARCHAR(100),
    gateway_reference VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    paid_at TIMESTAMPTZ,
    CONSTRAINT uq_billing_payment_idempotency UNIQUE (company_id, idempotency_key)
);

CREATE INDEX idx_billing_payments_pending
    ON billing_payments (created_at)
    WHERE status = 'pending';

CREATE TABLE billing_payment_invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id UUID NOT NULL UNIQUE REFERENCES billing_payments(id) ON DELETE RESTRICT,
    company_id UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    plan_id UUID NOT NULL REFERENCES billing_plans(id) ON DELETE RESTRICT,
    invoice_number VARCHAR(50) NOT NULL UNIQUE,
    amount BIGINT NOT NULL CHECK (amount > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'paid', 'failed', 'cancelled')),
    issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    paid_at TIMESTAMPTZ,
    gateway_reference VARCHAR(100)
);

CREATE INDEX idx_billing_payment_invoices_company_issued
    ON billing_payment_invoices (company_id, issued_at DESC);

CREATE TABLE billing_webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_key VARCHAR(64) NOT NULL UNIQUE,
    order_code BIGINT NOT NULL,
    payload JSONB NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
