package com.matchajob.billing;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

@Service
public class BillingQuotaService {
    private static final UUID STARTER_PLAN_ID = UUID.fromString("10000000-0000-0000-0000-000000000001");
    private final JdbcClient jdbcClient;

    public BillingQuotaService(JdbcClient jdbcClient) {
        this.jdbcClient = jdbcClient;
    }

    @Transactional
    public void reserveActiveJob(UUID companyId) {
        ensureActiveSubscription(companyId);
        SubscriptionUsage usage = jdbcClient.sql("""
                SELECT subscription.id,
                       (SELECT COUNT(*)::INTEGER
                        FROM jobs
                        WHERE jobs.company_id = subscription.company_id
                          AND jobs.deleted_at IS NULL
                          AND LOWER(jobs.status) = 'active') AS jobs_used,
                       plan.quota
                FROM company_subscriptions subscription
                JOIN billing_plans plan ON plan.id = subscription.plan_id
                WHERE subscription.company_id = ?
                  AND subscription.status = 'active'
                  AND (subscription.expires_at IS NULL OR subscription.expires_at > now())
                ORDER BY subscription.started_at DESC, subscription.id DESC
                LIMIT 1
                FOR UPDATE OF subscription
                """)
                .param(companyId)
                .query((rs, rowNum) -> new SubscriptionUsage(
                        rs.getObject("id", UUID.class),
                        rs.getInt("jobs_used"),
                        rs.getInt("quota")))
                .optional()
                .orElseThrow(() -> new IllegalStateException("No active billing subscription is available."));

        int effectiveQuota = resolveEffectiveQuota(companyId, usage.quota());
        if (usage.jobsUsed() >= effectiveQuota) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The active job quota for this plan has been reached.");
        }
        jdbcClient.sql("""
                UPDATE company_subscriptions
                SET jobs_used = ?, updated_at = now()
                WHERE id = ?
                """)
                .params(usage.jobsUsed() + 1, usage.subscriptionId())
                .update();
    }

    private int resolveEffectiveQuota(UUID companyId, int companySubscriptionQuota) {
        return jdbcClient.sql("""
                SELECT CASE LOWER(plan_code)
                           WHEN 'scale' THEN 999
                           WHEN 'growth' THEN 15
                           ELSE 2
                       END AS quota
                FROM employer_subscriptions
                WHERE company_id = ?
                  AND status IN ('active', 'cancelled_at_period_end')
                  AND (current_period_end IS NULL OR current_period_end > now())
                LIMIT 1
                """)
                .param(companyId)
                .query(Integer.class)
                .optional()
                .map(employerQuota -> Math.max(companySubscriptionQuota, employerQuota))
                .orElse(companySubscriptionQuota);
    }

    @Transactional
    public void releaseActiveJob(UUID companyId) {
        ensureActiveSubscription(companyId);
        jdbcClient.sql("""
                UPDATE company_subscriptions
                SET jobs_used = GREATEST((
                    SELECT COUNT(*)::INTEGER
                    FROM jobs
                    WHERE jobs.company_id = company_subscriptions.company_id
                      AND jobs.deleted_at IS NULL
                      AND LOWER(jobs.status) = 'active'
                ) - 1, 0),
                    updated_at = now()
                WHERE company_id = ?
                  AND status = 'active'
                  AND (expires_at IS NULL OR expires_at > now())
                """)
                .param(companyId)
                .update();
    }

    @Transactional
    public void ensureActiveSubscription(UUID companyId) {
        jdbcClient.sql("""
                UPDATE company_subscriptions
                SET status = 'expired', updated_at = now()
                WHERE company_id = ?
                  AND status = 'active'
                  AND expires_at IS NOT NULL
                  AND expires_at <= now()
                """)
                .param(companyId)
                .update();

        jdbcClient.sql("""
                INSERT INTO company_subscriptions (company_id, plan_id, status, started_at, expires_at, jobs_used)
                SELECT ?, ?, 'active', now(), now() + INTERVAL '30 days',
                       (SELECT COUNT(*)::INTEGER
                        FROM jobs
                        WHERE jobs.company_id = ?
                          AND jobs.deleted_at IS NULL
                          AND LOWER(jobs.status) = 'active')
                WHERE NOT EXISTS (
                    SELECT 1 FROM company_subscriptions
                    WHERE company_id = ? AND status = 'active'
                )
                ON CONFLICT (company_id) WHERE status = 'active' DO NOTHING
                """)
                .params(companyId, STARTER_PLAN_ID, companyId, companyId)
                .update();
    }

    private record SubscriptionUsage(UUID subscriptionId, int jobsUsed, int quota) {}
}
