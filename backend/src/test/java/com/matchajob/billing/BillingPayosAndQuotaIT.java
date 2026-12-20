package com.matchajob.billing;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.api.recruitment.dto.JobCreateRequest;
import com.matchajob.api.recruitment.service.JobService;
import com.matchajob.billing.BillingDtos.PaymentRow;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "matchajob.billing.payos.enabled=true",
        "matchajob.billing.payos.client-id=sandbox-test-client-id",
        "matchajob.billing.payos.api-key=sandbox-test-api-key",
        "matchajob.billing.payos.checksum-key=p8-16-sandbox-checksum-key-2026"
})
class BillingPayosAndQuotaIT {

    private static final String CHECKSUM_KEY = "p8-16-sandbox-checksum-key-2026";
    private static final UUID STARTER_PLAN_ID = UUID.fromString("10000000-0000-0000-0000-000000000001");
    private static final UUID GROWTH_MONTHLY_PLAN_ID = UUID.fromString("10000000-0000-0000-0000-000000000002");
    private static final UUID SCALE_MONTHLY_PLAN_ID = UUID.fromString("10000000-0000-0000-0000-000000000003");

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcClient jdbcClient;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private BillingPersistenceService persistenceService;

    @Autowired
    private BillingQuotaService quotaService;

    @Autowired
    private JobService jobService;

    private UUID testUserId;
    private UUID testCompanyId;

    @BeforeEach
    void setUpIsolatedCompany() {
        testUserId = UUID.randomUUID();
        testCompanyId = UUID.randomUUID();
        String suffix = testUserId.toString().substring(0, 8);

        jdbcClient.sql("""
                INSERT INTO users (id, email, password_hash, full_name, role, status)
                VALUES (?, ?, 'bcrypt-placeholder', ?, 'employer', 'active')
                """)
                .params(testUserId, "p816-" + suffix + "@matchajob.test", "P816 Employer " + suffix)
                .update();

        jdbcClient.sql("""
                INSERT INTO companies (id, owner_id, name)
                VALUES (?, ?, ?)
                """)
                .params(testCompanyId, testUserId, "P816 Company " + suffix)
                .update();

        jdbcClient.sql("""
                INSERT INTO company_members (company_id, user_id, role)
                VALUES (?, ?, 'owner')
                """)
                .params(testCompanyId, testUserId)
                .update();

        quotaService.ensureActiveSubscription(testCompanyId);
    }

    @AfterEach
    void tearDownIsolatedCompany() {
        jdbcClient.sql("DELETE FROM billing_webhook_events WHERE order_code IN (SELECT order_code FROM billing_payments WHERE company_id = ?)")
                .param(testCompanyId).update();
        jdbcClient.sql("DELETE FROM billing_payment_invoices WHERE company_id = ?")
                .param(testCompanyId).update();
        jdbcClient.sql("DELETE FROM billing_payments WHERE company_id = ?")
                .param(testCompanyId).update();
        jdbcClient.sql("DELETE FROM company_subscriptions WHERE company_id = ?")
                .param(testCompanyId).update();
        jdbcClient.sql("DELETE FROM jobs WHERE company_id = ?")
                .param(testCompanyId).update();
        jdbcClient.sql("DELETE FROM company_members WHERE company_id = ?")
                .param(testCompanyId).update();
        jdbcClient.sql("DELETE FROM companies WHERE id = ?")
                .param(testCompanyId).update();
        jdbcClient.sql("DELETE FROM users WHERE id = ?")
                .param(testUserId).update();
    }

    @Test
    void paidWebhook_grantsEntitlementOnce_andKeepsPaymentInvoiceSubscriptionConsistent() throws Exception {
        PaymentRow payment = persistenceService.prepareCheckout(
                testCompanyId, testUserId, GROWTH_MONTHLY_PLAN_ID, "p816-paid-" + UUID.randomUUID());

        String payload = signedWebhookEnvelope(Map.of(
                "orderCode", payment.orderCode(),
                "amount", payment.amount(),
                "code", "00",
                "desc", "success",
                "reference", "FT26120001",
                "paymentLinkId", "link-paid-01"
        ));

        // 1st delivery: activates Growth plan
        mockMvc.perform(post("/v1/billing/webhooks/payos")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value("00"))
                .andExpect(jsonPath("$.success").value(true));

        UUID activeSubIdAfterFirst = activeSubscriptionId(testCompanyId);
        assertThat(activeSubscriptionPlanId(testCompanyId)).isEqualTo(GROWTH_MONTHLY_PLAN_ID);
        assertThat(activeSubscriptionCount(testCompanyId)).isEqualTo(1);
        assertThat(paymentStatus(payment.orderCode())).isEqualTo("paid");
        assertThat(invoiceStatus(payment.orderCode())).isEqualTo("paid");

        // 2nd & 3rd duplicate deliveries: strictly idempotent, entitlement granted only once
        for (int i = 0; i < 2; i++) {
            mockMvc.perform(post("/v1/billing/webhooks/payos")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(payload))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.success").value(true));
        }

        assertThat(activeSubscriptionId(testCompanyId)).isEqualTo(activeSubIdAfterFirst);
        assertThat(activeSubscriptionCount(testCompanyId)).isEqualTo(1);
        assertThat(webhookEventCount(payment.orderCode())).isEqualTo(1);
    }

    @Test
    void cancelledWebhook_marksCancelledWithoutGrantingEntitlement() throws Exception {
        PaymentRow payment = persistenceService.prepareCheckout(
                testCompanyId, testUserId, GROWTH_MONTHLY_PLAN_ID, "p816-cancel-" + UUID.randomUUID());

        String payload = signedWebhookEnvelope(Map.of(
                "orderCode", payment.orderCode(),
                "amount", payment.amount(),
                "status", "CANCELLED",
                "code", "01",
                "desc", "cancelled",
                "reference", "CANCEL-REF-01"
        ));

        mockMvc.perform(post("/v1/billing/webhooks/payos")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isOk());

        assertThat(paymentStatus(payment.orderCode())).isEqualTo("cancelled");
        assertThat(invoiceStatus(payment.orderCode())).isEqualTo("cancelled");
        assertThat(activeSubscriptionPlanId(testCompanyId)).isEqualTo(STARTER_PLAN_ID);
    }

    @Test
    void forgedSignatureAndUnderpaidWebhook_rejectAndNeverMutateDb() throws Exception {
        PaymentRow payment = persistenceService.prepareCheckout(
                testCompanyId, testUserId, GROWTH_MONTHLY_PLAN_ID, "p816-forged-" + UUID.randomUUID());

        // Case A: Invalid signature
        String forged = """
                {
                  "success": true,
                  "data": {
                    "orderCode": %d,
                    "amount": %d,
                    "code": "00",
                    "desc": "success",
                    "reference": "FAKE-REF"
                  },
                  "signature": "0000000000000000000000000000000000000000000000000000000000000000"
                }
                """.formatted(payment.orderCode(), payment.amount());

        mockMvc.perform(post("/v1/billing/webhooks/payos")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(forged))
                .andExpect(status().isBadRequest());

        assertThat(paymentStatus(payment.orderCode())).isEqualTo("pending");
        assertThat(invoiceStatus(payment.orderCode())).isEqualTo("pending");
        assertThat(activeSubscriptionPlanId(testCompanyId)).isEqualTo(STARTER_PLAN_ID);
        assertThat(webhookEventCount(payment.orderCode())).isZero();

        // Case B: Valid signature, but underpaid amount
        String underpaid = signedWebhookEnvelope(Map.of(
                "orderCode", payment.orderCode(),
                "amount", payment.amount() - 10_000L,
                "code", "00",
                "desc", "underpaid",
                "reference", "UNDERPAID-REF"
        ));

        mockMvc.perform(post("/v1/billing/webhooks/payos")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(underpaid))
                .andExpect(status().isBadRequest());

        assertThat(paymentStatus(payment.orderCode())).isEqualTo("pending");
        assertThat(invoiceStatus(payment.orderCode())).isEqualTo("pending");
        assertThat(activeSubscriptionPlanId(testCompanyId)).isEqualTo(STARTER_PLAN_ID);
        assertThat(webhookEventCount(payment.orderCode())).isZero();
    }

    @Test
    void lateWebhookAfterReconcileOrPaid_doesNotCorruptState() throws Exception {
        PaymentRow payment = persistenceService.prepareCheckout(
                testCompanyId, testUserId, SCALE_MONTHLY_PLAN_ID, "p816-late-" + UUID.randomUUID());

        // Simulate reconcile completing payment first
        JsonNode reconcileData = objectMapper.readTree("""
                {"orderCode": %d, "amount": %d, "status": "PAID", "reference": "RECON-01"}
                """.formatted(payment.orderCode(), payment.amount()));
        persistenceService.applyGatewaySignal(new PayosGatewayClient.PaymentSignal(
                payment.orderCode(), payment.amount(), "PAID", "RECON-01", reconcileData, "00"));

        UUID activeSubId = activeSubscriptionId(testCompanyId);
        assertThat(activeSubscriptionPlanId(testCompanyId)).isEqualTo(SCALE_MONTHLY_PLAN_ID);

        // Late PAID webhook with different reference arrives later
        String latePaid = signedWebhookEnvelope(Map.of(
                "orderCode", payment.orderCode(),
                "amount", payment.amount(),
                "code", "00",
                "desc", "success",
                "reference", "LATE-WEBHOOK-01"
        ));
        mockMvc.perform(post("/v1/billing/webhooks/payos")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(latePaid))
                .andExpect(status().isOk());

        // Late CANCELLED webhook arrives even later
        String lateCancel = signedWebhookEnvelope(Map.of(
                "orderCode", payment.orderCode(),
                "amount", payment.amount(),
                "status", "CANCELLED",
                "code", "01",
                "desc", "late-cancel",
                "reference", "LATE-CANCEL-01"
        ));
        mockMvc.perform(post("/v1/billing/webhooks/payos")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(lateCancel))
                .andExpect(status().isOk());

        assertThat(paymentStatus(payment.orderCode())).isEqualTo("paid");
        assertThat(invoiceStatus(payment.orderCode())).isEqualTo("paid");
        assertThat(activeSubscriptionId(testCompanyId)).isEqualTo(activeSubId);
        assertThat(activeSubscriptionPlanId(testCompanyId)).isEqualTo(SCALE_MONTHLY_PLAN_ID);
    }

    @Test
    void concurrentActiveJobPublishing_enforcesStarterQuotaStrictlyUnderRowLock() throws Exception {
        // Starter plan quota is 2 active jobs
        int concurrentRequests = 6;
        ExecutorService executor = Executors.newFixedThreadPool(concurrentRequests);
        CountDownLatch ready = new CountDownLatch(concurrentRequests);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger succeeded = new AtomicInteger();
        AtomicInteger quotaRejected = new AtomicInteger();
        List<Future<?>> futures = new ArrayList<>();

        try {
            for (int i = 0; i < concurrentRequests; i++) {
                final int idx = i;
                futures.add(executor.submit(() -> {
                    ready.countDown();
                    try {
                        start.await(5, TimeUnit.SECONDS);
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                        return;
                    }
                    JobCreateRequest request = JobCreateRequest.builder()
                            .companyId(testCompanyId)
                            .createdBy(testUserId)
                            .title("Concurrent Quota Job " + idx + " " + UUID.randomUUID())
                            .level("middle")
                            .workType("full_time")
                            .location("TP. Hồ Chí Minh")
                            .salaryMode("negotiable")
                            .status("active")
                            .deadline(LocalDate.now().plusDays(14))
                            .build();
                    try {
                        jobService.createJob(request);
                        succeeded.incrementAndGet();
                    } catch (ResponseStatusException ex) {
                        if (ex.getStatusCode().value() == 409) {
                            quotaRejected.incrementAndGet();
                        } else {
                            throw ex;
                        }
                    }
                }));
            }

            assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
            start.countDown();
            for (Future<?> future : futures) {
                future.get(15, TimeUnit.SECONDS);
            }
        } finally {
            executor.shutdownNow();
        }

        assertThat(succeeded.get()).isEqualTo(2);
        assertThat(quotaRejected.get()).isEqualTo(concurrentRequests - 2);

        int activeJobsInDb = jdbcClient.sql("""
                SELECT COUNT(*)::INTEGER FROM jobs
                WHERE company_id = ? AND deleted_at IS NULL AND LOWER(status) = 'active'
                """)
                .param(testCompanyId)
                .query(Integer.class)
                .single();
        int jobsUsedInSub = jdbcClient.sql("""
                SELECT jobs_used FROM company_subscriptions
                WHERE company_id = ? AND status = 'active'
                """)
                .param(testCompanyId)
                .query(Integer.class)
                .single();

        assertThat(activeJobsInDb).isEqualTo(2);
        assertThat(jobsUsedInSub).isEqualTo(2);
    }

    private String paymentStatus(long orderCode) {
        return jdbcClient.sql("SELECT status FROM billing_payments WHERE order_code = ?")
                .param(orderCode).query(String.class).single();
    }

    private String invoiceStatus(long orderCode) {
        return jdbcClient.sql("""
                SELECT inv.status
                FROM billing_payment_invoices inv
                JOIN billing_payments p ON p.id = inv.payment_id
                WHERE p.order_code = ?
                """)
                .param(orderCode).query(String.class).single();
    }

    private UUID activeSubscriptionId(UUID companyId) {
        return jdbcClient.sql("SELECT id FROM company_subscriptions WHERE company_id = ? AND status = 'active'")
                .param(companyId).query(UUID.class).single();
    }

    private UUID activeSubscriptionPlanId(UUID companyId) {
        return jdbcClient.sql("SELECT plan_id FROM company_subscriptions WHERE company_id = ? AND status = 'active'")
                .param(companyId).query(UUID.class).single();
    }

    private int activeSubscriptionCount(UUID companyId) {
        return jdbcClient.sql("SELECT COUNT(*)::INTEGER FROM company_subscriptions WHERE company_id = ? AND status = 'active'")
                .param(companyId).query(Integer.class).single();
    }

    private int webhookEventCount(long orderCode) {
        return jdbcClient.sql("SELECT COUNT(*)::INTEGER FROM billing_webhook_events WHERE order_code = ?")
                .param(orderCode).query(Integer.class).single();
    }

    private String signedWebhookEnvelope(Map<String, Object> dataFields) throws Exception {
        Map<String, String> sorted = new TreeMap<>();
        for (Map.Entry<String, Object> entry : dataFields.entrySet()) {
            sorted.put(entry.getKey(), entry.getValue() == null ? "" : String.valueOf(entry.getValue()));
        }
        String canonical = sorted.entrySet().stream()
                .map(e -> e.getKey() + "=" + e.getValue())
                .collect(java.util.stream.Collectors.joining("&"));
        String signature = hmacSha256(canonical, CHECKSUM_KEY);

        Map<String, Object> envelope = Map.of(
                "code", "00",
                "desc", "success",
                "success", true,
                "data", dataFields,
                "signature", signature
        );
        return objectMapper.writeValueAsString(envelope);
    }

    private static String hmacSha256(String value, String key) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return HexFormat.of().formatHex(mac.doFinal(value.getBytes(StandardCharsets.UTF_8)));
    }
}
