package com.matchajob.billing;

import com.fasterxml.jackson.databind.JsonNode;
import com.matchajob.billing.BillingDtos.InvoiceRow;
import com.matchajob.billing.BillingDtos.PaymentRow;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
public class BillingPersistenceService {
    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private final JdbcClient jdbcClient;

    public BillingPersistenceService(JdbcClient jdbcClient) {
        this.jdbcClient = jdbcClient;
    }

    @Transactional
    public PaymentRow prepareCheckout(UUID companyId, UUID userId, UUID planId, String idempotencyKey) {
        Optional<PaymentRow> existing = findByIdempotencyKey(companyId, idempotencyKey, true);
        if (existing.isPresent()) {
            PaymentRow payment = existing.get();
            if (!payment.planId().equals(planId)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This idempotency key was already used for another plan.");
            }
            if (!"pending".equals(payment.status())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This payment request is no longer pending.");
            }
            return payment;
        }

        String targetPlanName = jdbcClient.sql("""
                SELECT name
                FROM billing_plans
                WHERE id = ? AND is_active = TRUE AND price > 0
                """)
                .param(planId)
                .query(String.class)
                .optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "The selected plan is unavailable."));

        String currentPlanName = jdbcClient.sql("""
                SELECT plan.name
                FROM company_subscriptions sub
                JOIN billing_plans plan ON plan.id = sub.plan_id
                WHERE sub.company_id = ?
                  AND sub.status = 'active'
                  AND (sub.expires_at IS NULL OR sub.expires_at > now())
                ORDER BY sub.started_at DESC, sub.id DESC
                LIMIT 1
                """)
                .param(companyId)
                .query(String.class)
                .optional()
                .orElse("Starter");

        int targetRank = planTierRank(targetPlanName);
        int currentRank = planTierRank(currentPlanName);
        if (targetRank < currentRank) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Downgrading to a lower tier is not allowed while a higher plan is active.");
        }
        if (targetRank == currentRank) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The company is already on this plan tier.");
        }

        int inserted = jdbcClient.sql("""
                INSERT INTO billing_payments (company_id, plan_id, created_by, order_code, idempotency_key, amount)
                SELECT ?, plan.id, ?, nextval('billing_order_code_seq'), ?, plan.price
                FROM billing_plans plan
                WHERE plan.id = ? AND plan.is_active = TRUE AND plan.price > 0
                ON CONFLICT (company_id, idempotency_key) DO NOTHING
                """)
                .params(companyId, userId, idempotencyKey, planId)
                .update();

        if (inserted == 0) {
            PaymentRow racedPayment = findByIdempotencyKey(companyId, idempotencyKey, true)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "The selected plan is unavailable."));
            if (!racedPayment.planId().equals(planId)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This idempotency key was already used for another plan.");
            }
            if (!"pending".equals(racedPayment.status())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This payment request is no longer pending.");
            }
            return racedPayment;
        }

        PaymentRow payment = findByIdempotencyKey(companyId, idempotencyKey, true)
                .orElseThrow(() -> new IllegalStateException("New billing payment could not be loaded."));
        jdbcClient.sql("""
                INSERT INTO billing_payment_invoices
                    (payment_id, company_id, plan_id, invoice_number, amount, status)
                VALUES (?, ?, ?, ?, ?, 'pending')
                """)
                .params(payment.id(), companyId, planId, invoiceNumber(payment.orderCode()), payment.amount())
                .update();
        return findByIdempotencyKey(companyId, idempotencyKey, true)
                .orElseThrow(() -> new IllegalStateException("Billing invoice could not be loaded."));
    }

    @Transactional
    public PaymentRow storeCheckoutLink(UUID paymentId, String checkoutUrl, String paymentLinkId) {
        jdbcClient.sql("""
                UPDATE billing_payments
                SET checkout_url = ?, payment_link_id = ?, updated_at = now()
                WHERE id = ? AND status = 'pending'
                """)
                .params(checkoutUrl, paymentLinkId, paymentId)
                .update();
        return findById(paymentId)
                .orElseThrow(() -> new IllegalStateException("Billing payment disappeared while saving checkout."));
    }

    @Transactional
    public Optional<PaymentRow> findByIdempotencyKey(UUID companyId, String idempotencyKey, boolean lock) {
        String query = paymentSelect() + """
                WHERE payment.company_id = ? AND payment.idempotency_key = ?
                """ + (lock ? " FOR UPDATE OF payment" : "");
        return jdbcClient.sql(query)
                .params(companyId, idempotencyKey)
                .query((rs, rowNum) -> paymentRow(rs.getObject("id", UUID.class),
                        rs.getObject("company_id", UUID.class),
                        rs.getObject("plan_id", UUID.class),
                        rs.getLong("order_code"),
                        rs.getLong("amount"),
                        rs.getString("status"),
                        rs.getString("checkout_url"),
                        rs.getString("payment_link_id"),
                        rs.getString("invoice_number"),
                        rs.getString("plan_name"),
                        rs.getString("currency")))
                .optional();
    }

    @Transactional(readOnly = true)
    public Optional<PaymentRow> findById(UUID paymentId) {
        return jdbcClient.sql(paymentSelect() + " WHERE payment.id = ?")
                .param(paymentId)
                .query((rs, rowNum) -> paymentRow(rs.getObject("id", UUID.class),
                        rs.getObject("company_id", UUID.class),
                        rs.getObject("plan_id", UUID.class),
                        rs.getLong("order_code"),
                        rs.getLong("amount"),
                        rs.getString("status"),
                        rs.getString("checkout_url"),
                        rs.getString("payment_link_id"),
                        rs.getString("invoice_number"),
                        rs.getString("plan_name"),
                        rs.getString("currency")))
                .optional();
    }

    @Transactional(readOnly = true)
    public Optional<PaymentRow> findPayment(UUID companyId, long orderCode) {
        return jdbcClient.sql(paymentSelect() + """
                WHERE payment.company_id = ? AND payment.order_code = ?
                """)
                .params(companyId, orderCode)
                .query((rs, rowNum) -> paymentRow(rs.getObject("id", UUID.class),
                        rs.getObject("company_id", UUID.class),
                        rs.getObject("plan_id", UUID.class),
                        rs.getLong("order_code"),
                        rs.getLong("amount"),
                        rs.getString("status"),
                        rs.getString("checkout_url"),
                        rs.getString("payment_link_id"),
                        rs.getString("invoice_number"),
                        rs.getString("plan_name"),
                        rs.getString("currency")))
                .optional();
    }

    @Transactional
    public void applyGatewaySignal(PayosGatewayClient.PaymentSignal signal) {
        PaymentRow payment = jdbcClient.sql(paymentSelect() + """
                WHERE payment.order_code = ?
                FOR UPDATE OF payment
                """)
                .param(signal.orderCode())
                .query((rs, rowNum) -> paymentRow(rs.getObject("id", UUID.class),
                        rs.getObject("company_id", UUID.class),
                        rs.getObject("plan_id", UUID.class),
                        rs.getLong("order_code"),
                        rs.getLong("amount"),
                        rs.getString("status"),
                        rs.getString("checkout_url"),
                        rs.getString("payment_link_id"),
                        rs.getString("invoice_number"),
                        rs.getString("plan_name"),
                        rs.getString("currency")))
                .optional()
                .orElse(null);
        if (payment == null) {
            // Acknowledge unknown/test orderCode (e.g. PayOS confirmWebhook probe orderCode=123) without failing.
            return;
        }

        if ("PAID".equalsIgnoreCase(signal.status()) && signal.amount() != payment.amount()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment amount does not match the invoice.");
        }

        String eventKey = eventKey(signal);
        int recorded = jdbcClient.sql("""
                INSERT INTO billing_webhook_events (event_key, order_code, payload)
                VALUES (?, ?, CAST(? AS jsonb))
                ON CONFLICT (event_key) DO NOTHING
                """)
                .params(eventKey, signal.orderCode(), signal.payload().toString())
                .update();
        if (recorded == 0 || !"pending".equals(payment.status())) {
            return;
        }

        String nextStatus = nextStatus(signal);
        if (nextStatus == null) {
            return;
        }

        jdbcClient.sql("""
                UPDATE billing_payments
                SET status = ?, gateway_reference = NULLIF(?, ''), paid_at = CASE WHEN ? = 'paid' THEN now() END,
                    updated_at = now()
                WHERE id = ? AND status = 'pending'
                """)
                .params(nextStatus, signal.reference(), nextStatus, payment.id())
                .update();
        jdbcClient.sql("""
                UPDATE billing_payment_invoices
                SET status = ?, gateway_reference = NULLIF(?, ''), paid_at = CASE WHEN ? = 'paid' THEN now() END
                WHERE payment_id = ?
                """)
                .params(nextStatus, signal.reference(), nextStatus, payment.id())
                .update();

        if ("paid".equals(nextStatus)) {
            activateEntitlement(payment);
        }
    }

    @Transactional(readOnly = true)
    public List<InvoiceRow> findInvoices(UUID companyId) {
        return jdbcClient.sql("""
                SELECT invoice.invoice_number, plan.name AS plan_name, invoice.amount,
                       plan.currency, invoice.status, invoice.issued_at, invoice.paid_at
                FROM billing_payment_invoices invoice
                JOIN billing_plans plan ON plan.id = invoice.plan_id
                WHERE invoice.company_id = ?
                ORDER BY invoice.issued_at DESC, invoice.id DESC
                LIMIT 20
                """)
                .param(companyId)
                .query((rs, rowNum) -> new InvoiceRow(
                        rs.getString("invoice_number"),
                        rs.getString("plan_name"),
                        rs.getLong("amount"),
                        rs.getString("currency"),
                        rs.getString("status"),
                        rs.getTimestamp("issued_at").toInstant(),
                        rs.getTimestamp("paid_at") == null ? null : rs.getTimestamp("paid_at").toInstant()))
                .list();
    }

    private void activateEntitlement(PaymentRow payment) {
        jdbcClient.sql("SELECT id FROM companies WHERE id = ? FOR UPDATE")
                .param(payment.companyId())
                .query(UUID.class)
                .single();
        jdbcClient.sql("""
                UPDATE company_subscriptions
                SET status = 'expired', updated_at = now()
                WHERE company_id = ? AND status = 'active'
                """)
                .param(payment.companyId())
                .update();
        LocalDate todayVn = LocalDate.now(VN_ZONE);
        jdbcClient.sql("""
                INSERT INTO company_subscriptions
                    (company_id, plan_id, status, started_at, expires_at, jobs_used)
                SELECT ?, plan.id, 'active', now(),
                       now() + CASE WHEN LOWER(plan.period) IN ('year', 'yearly', 'annual')
                                    THEN INTERVAL '1 year' ELSE INTERVAL '1 month' END,
                       (SELECT COUNT(*)::INTEGER
                        FROM jobs
                        WHERE jobs.company_id = ?
                          AND jobs.deleted_at IS NULL
                          AND LOWER(jobs.status) = 'active'
                          AND (jobs.deadline IS NULL OR jobs.deadline >= ?))
                FROM billing_plans plan
                WHERE plan.id = ?
                """)
                .params(payment.companyId(), payment.companyId(), todayVn, payment.planId())
                .update();
    }

    private static String nextStatus(PayosGatewayClient.PaymentSignal signal) {
        String status = signal.status().toUpperCase();
        if ("PAID".equals(status) && ("00".equals(signal.code()) || signal.code().isBlank())) {
            return "paid";
        }
        return switch (status) {
            case "CANCELLED" -> "cancelled";
            case "EXPIRED", "FAILED" -> "failed";
            default -> null;
        };
    }

    private String eventKey(PayosGatewayClient.PaymentSignal signal) {
        String source = signal.orderCode() + "|" + signal.amount() + "|" + signal.status() + "|"
                + signal.reference() + "|" + signal.code();
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(source.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is unavailable.", exception);
        }
    }

    private static PaymentRow paymentRow(UUID id, UUID companyId, UUID planId, long orderCode, long amount,
                                         String status, String checkoutUrl, String paymentLinkId,
                                         String invoiceNumber, String planName, String currency) {
        return new PaymentRow(id, companyId, planId, orderCode, amount, status, checkoutUrl,
                paymentLinkId, invoiceNumber, planName, currency);
    }

    private static String paymentSelect() {
        return """
                SELECT payment.id, payment.company_id, payment.plan_id, payment.order_code, payment.amount,
                       payment.status, payment.checkout_url, payment.payment_link_id,
                       invoice.invoice_number, plan.name AS plan_name, plan.currency
                FROM billing_payments payment
                JOIN billing_plans plan ON plan.id = payment.plan_id
                LEFT JOIN billing_payment_invoices invoice ON invoice.payment_id = payment.id
                """;
    }

    private static String invoiceNumber(long orderCode) {
        return "MJ-" + orderCode;
    }

    private static int planTierRank(String planName) {
        if (planName == null) return 0;
        return switch (planName.trim().toLowerCase()) {
            case "scale" -> 2;
            case "growth" -> 1;
            default -> 0;
        };
    }
}
