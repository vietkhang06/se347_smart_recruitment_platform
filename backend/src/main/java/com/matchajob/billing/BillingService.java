package com.matchajob.billing;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.billing.BillingDtos.Checkout;
import com.matchajob.billing.BillingDtos.Invoice;
import com.matchajob.billing.BillingDtos.InvoiceRow;
import com.matchajob.billing.BillingDtos.PaymentRow;
import com.matchajob.billing.BillingDtos.PaymentStatus;
import com.matchajob.billing.BillingDtos.Plan;
import com.matchajob.billing.BillingDtos.PlanRow;
import com.matchajob.billing.BillingDtos.Summary;
import com.matchajob.security.ResourceOwnershipService;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;

@Service("employerBillingService")
public class BillingService {
    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final int CHECKOUT_LOCK_STRIPES = 64;
    private final JdbcClient jdbcClient;
    private final ObjectMapper objectMapper;
    private final ResourceOwnershipService ownershipService;
    private final BillingQuotaService quotaService;
    private final BillingPersistenceService persistenceService;
    private final PayosGatewayClient payosGatewayClient;
    private final Object[] checkoutLocks = new Object[CHECKOUT_LOCK_STRIPES];

    public BillingService(
            JdbcClient jdbcClient,
            ObjectMapper objectMapper,
            ResourceOwnershipService ownershipService,
            BillingQuotaService quotaService,
            BillingPersistenceService persistenceService,
            PayosGatewayClient payosGatewayClient) {
        this.jdbcClient = jdbcClient;
        this.objectMapper = objectMapper;
        this.ownershipService = ownershipService;
        this.quotaService = quotaService;
        this.persistenceService = persistenceService;
        this.payosGatewayClient = payosGatewayClient;
        for (int i = 0; i < CHECKOUT_LOCK_STRIPES; i++) {
            checkoutLocks[i] = new Object();
        }
    }

    public Summary getSummary(UUID userId, UUID companyId) {
        ownershipService.checkEmployerCompanyOwnership(userId, companyId);
        quotaService.ensureActiveSubscription(companyId);

        LocalDate todayVn = LocalDate.now(VN_ZONE);
        CurrentUsage current = jdbcClient.sql("""
                SELECT plan.id, plan.quota,
                       (SELECT COUNT(*)::INTEGER
                        FROM jobs
                        WHERE jobs.company_id = subscription.company_id
                          AND jobs.deleted_at IS NULL
                          AND LOWER(jobs.status) = 'active'
                          AND (jobs.deadline IS NULL OR jobs.deadline >= ?)) AS jobs_used
                FROM company_subscriptions subscription
                JOIN billing_plans plan ON plan.id = subscription.plan_id
                WHERE subscription.company_id = ?
                  AND subscription.status = 'active'
                  AND (subscription.expires_at IS NULL OR subscription.expires_at > now())
                ORDER BY subscription.started_at DESC, subscription.id DESC
                LIMIT 1
                """)
                .params(todayVn, companyId)
                .query((rs, rowNum) -> new CurrentUsage(
                        rs.getObject("id", UUID.class),
                        rs.getInt("quota"),
                        rs.getInt("jobs_used")))
                .single();

        List<PlanRow> planRows = jdbcClient.sql("""
                SELECT id, name, price, currency, period, quota, features::text AS features,
                       (id = ?) AS current
                FROM billing_plans
                WHERE is_active = TRUE
                ORDER BY sort_order ASC, name ASC
                """)
                .param(current.planId())
                .query((rs, rowNum) -> new PlanRow(
                        rs.getObject("id", UUID.class),
                        rs.getString("name"),
                        rs.getLong("price"),
                        rs.getString("currency"),
                        rs.getString("period"),
                        rs.getInt("quota"),
                        rs.getString("features"),
                        rs.getBoolean("current")))
                .list();

        List<Invoice> invoices = persistenceService.findInvoices(companyId).stream()
                .map(BillingService::toInvoice)
                .toList();
        return new Summary(
                planRows.stream().map(this::toPlan).toList(),
                current.jobsUsed(),
                current.quota(),
                invoices);
    }

    public Checkout createCheckout(UUID userId, BillingDtos.CheckoutRequest request) {
        ownershipService.checkEmployerCompanyOwnership(userId, request.companyId());
        payosGatewayClient.requireConfigured();
        PaymentRow payment = persistenceService.prepareCheckout(
                request.companyId(), userId, request.planId(), request.idempotencyKey());
        if (payment.checkoutUrl() == null || payment.checkoutUrl().isBlank()) {
            Object lock = checkoutLocks[Math.floorMod(payment.id().hashCode(), CHECKOUT_LOCK_STRIPES)];
            synchronized (lock) {
                PaymentRow latest = persistenceService.findById(payment.id()).orElse(payment);
                if (latest.checkoutUrl() == null || latest.checkoutUrl().isBlank()) {
                    PayosGatewayClient.CheckoutLink link = payosGatewayClient.createPaymentLink(
                            latest.orderCode(),
                            latest.amount(),
                            "Plan-" + latest.orderCode());
                    payment = persistenceService.storeCheckoutLink(latest.id(), link.checkoutUrl(), link.paymentLinkId());
                } else {
                    payment = latest;
                }
            }
        }
        return new Checkout(payment.orderCode(), payment.status(), payment.checkoutUrl(), payment.invoiceNumber(),
                payment.amount(), payment.currency(), payment.planName());
    }

    @Transactional(readOnly = true)
    public PaymentStatus getPaymentStatus(UUID userId, UUID companyId, long orderCode) {
        ownershipService.checkEmployerCompanyOwnership(userId, companyId);
        PaymentRow payment = persistenceService.findPayment(companyId, orderCode)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Payment order was not found."));
        return toPaymentStatus(payment);
    }

    public PaymentStatus reconcilePayment(UUID userId, UUID companyId, long orderCode) {
        ownershipService.checkEmployerCompanyOwnership(userId, companyId);
        PaymentRow payment = persistenceService.findPayment(companyId, orderCode)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Payment order was not found."));
        PayosGatewayClient.PaymentSignal signal = payosGatewayClient.getPaymentLink(orderCode);
        persistenceService.applyGatewaySignal(signal);
        PaymentRow refreshed = persistenceService.findPayment(companyId, orderCode)
                .orElseThrow(() -> new IllegalStateException("Payment order disappeared during reconciliation."));
        return toPaymentStatus(refreshed);
    }

    public void processWebhook(JsonNode envelope) {
        PayosGatewayClient.PaymentSignal signal = payosGatewayClient.verifyWebhook(envelope);
        persistenceService.applyGatewaySignal(signal);
    }

    private Plan toPlan(PlanRow row) {
        try {
            List<String> features = objectMapper.readValue(row.features(), new TypeReference<>() {});
            return new Plan(row.id(), row.name(), row.price(), row.currency(), row.period(), row.quota(),
                    features, row.current());
        } catch (IOException exception) {
            throw new IllegalStateException("Billing plan features contain invalid JSON.", exception);
        }
    }

    private static Invoice toInvoice(InvoiceRow row) {
        return new Invoice(row.invoiceNumber(), row.planName(), row.amount(), row.currency(), row.status(),
                row.issuedAt(), row.paidAt());
    }

    private static PaymentStatus toPaymentStatus(PaymentRow payment) {
        return new PaymentStatus(payment.orderCode(), payment.status(), payment.checkoutUrl(),
                payment.invoiceNumber(), payment.amount(), payment.currency(), payment.planName());
    }

    private record CurrentUsage(UUID planId, int quota, int jobsUsed) {}
}
