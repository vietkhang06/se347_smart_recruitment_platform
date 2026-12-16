package com.matchajob.billing;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.UUID;

@Service
public class BillingQuotaService {
    private static final UUID STARTER_PLAN_ID = UUID.fromString("10000000-0000-0000-0000-000000000001");
    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private final JdbcClient jdbcClient;

    public BillingQuotaService(JdbcClient jdbcClient) {
        this.jdbcClient = jdbcClient;
    }

    @Transactional
    public void reserveActiveJob(UUID companyId) {
        jdbcClient.sql("SELECT id FROM companies WHERE id = ? FOR UPDATE")
                .param(companyId)
                .query(UUID.class)
                .optional()
                .orElseThrow(() -> new IllegalStateException("Company was not found for billing quota check."));

        ensureActiveSubscription(companyId);
        SubscriptionUsage usage = jdbcClient.sql("""
                SELECT subscription.id, plan.quota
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
                        0,
                        rs.getInt("quota")))
                .optional()
                .orElseThrow(() -> new IllegalStateException("No active billing subscription is available."));

        LocalDate todayVn = LocalDate.now(VN_ZONE);
        int activeJobsUsed = jdbcClient.sql("""
                SELECT COUNT(*)::INTEGER
                FROM jobs
                WHERE company_id = ?
                  AND deleted_at IS NULL
                  AND LOWER(status) = 'active'
                  AND (deadline IS NULL OR deadline >= ?)
                """)
                .params(companyId, todayVn)
                .query(Integer.class)
                .single();

        if (activeJobsUsed >= usage.quota()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The active job quota for this plan has been reached.");
        }
        jdbcClient.sql("""
                UPDATE company_subscriptions
                SET jobs_used = ?, updated_at = now()
                WHERE id = ?
                """)
                .params(activeJobsUsed + 1, usage.subscriptionId())
                .update();
    }

    @Transactional
    public void releaseActiveJob(UUID companyId) {
        ensureActiveSubscription(companyId);
        LocalDate todayVn = LocalDate.now(VN_ZONE);
        jdbcClient.sql("""
                UPDATE company_subscriptions
                SET jobs_used = GREATEST((
                    SELECT COUNT(*)::INTEGER
                    FROM jobs
                    WHERE jobs.company_id = company_subscriptions.company_id
                      AND jobs.deleted_at IS NULL
                      AND LOWER(jobs.status) = 'active'
                      AND (jobs.deadline IS NULL OR jobs.deadline >= ?)
                ) - 1, 0),
                    updated_at = now()
                WHERE company_id = ?
                  AND status = 'active'
                  AND (expires_at IS NULL OR expires_at > now())
                """)
                .params(todayVn, companyId)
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

        LocalDate todayVn = LocalDate.now(VN_ZONE);
        jdbcClient.sql("""
                INSERT INTO company_subscriptions (company_id, plan_id, status, started_at, expires_at, jobs_used)
                SELECT ?, ?, 'active', now(), NULL,
                       (SELECT COUNT(*)::INTEGER
                        FROM jobs
                        WHERE jobs.company_id = ?
                          AND jobs.deleted_at IS NULL
                          AND LOWER(jobs.status) = 'active'
                          AND (jobs.deadline IS NULL OR jobs.deadline >= ?))
                WHERE NOT EXISTS (
                    SELECT 1 FROM company_subscriptions
                    WHERE company_id = ? AND status = 'active'
                )
                ON CONFLICT (company_id) WHERE status = 'active' DO NOTHING
                """)
                .params(companyId, STARTER_PLAN_ID, companyId, todayVn, companyId)
                .update();
    }

    private record SubscriptionUsage(UUID subscriptionId, int jobsUsed, int quota) {}
}
