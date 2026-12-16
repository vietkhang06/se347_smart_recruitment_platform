package com.matchajob.billing;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.billing.BillingDtos.Checkout;
import com.matchajob.billing.BillingDtos.CheckoutRequest;
import com.matchajob.billing.BillingDtos.PaymentRow;
import com.matchajob.security.ResourceOwnershipService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.server.ResponseStatusException;

import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class EmployerBillingServiceTest {

    @Mock private JdbcClient jdbcClient;
    @Mock private ResourceOwnershipService ownershipService;
    @Mock private BillingQuotaService quotaService;
    @Mock private BillingPersistenceService persistenceService;
    @Mock private PayosGatewayClient payosGatewayClient;

    private BillingService billingService;
    private UUID userId;
    private UUID companyId;
    private UUID planId;

    @BeforeEach
    void setUp() {
        billingService = new BillingService(
                jdbcClient,
                new ObjectMapper(),
                ownershipService,
                quotaService,
                persistenceService,
                payosGatewayClient
        );
        userId = UUID.randomUUID();
        companyId = UUID.randomUUID();
        planId = UUID.fromString("10000000-0000-0000-0000-000000000002");
    }

    @Test
    void createCheckout_reusesExistingCheckoutUrlWithoutCallingGatewayAgain() {
        UUID paymentId = UUID.randomUUID();
        PaymentRow existing = new PaymentRow(
                paymentId, companyId, planId, 700000000001L, 1_490_000L,
                "pending", "https://pay.payos.vn/web/abc", "link-1",
                "MJ-700000000001", "Growth", "VND"
        );
        when(persistenceService.prepareCheckout(companyId, userId, planId, "idem-1"))
                .thenReturn(existing);

        Checkout checkout = billingService.createCheckout(userId, new CheckoutRequest(companyId, planId, "idem-1"));

        assertThat(checkout.checkoutUrl()).isEqualTo("https://pay.payos.vn/web/abc");
        assertThat(checkout.status()).isEqualTo("pending");
        verify(payosGatewayClient, never()).createPaymentLink(anyLong(), anyLong(), anyString());
    }

    @Test
    void createCheckout_rejectsUnauthorizedCompanyBeforePreparingCheckout() {
        doThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Not owner"))
                .when(ownershipService).checkEmployerCompanyOwnership(userId, companyId);

        assertThatThrownBy(() -> billingService.createCheckout(
                userId, new CheckoutRequest(companyId, planId, "idem-2")))
                .isInstanceOf(ResponseStatusException.class)
                .extracting("status")
                .isEqualTo(HttpStatus.FORBIDDEN);

        verify(persistenceService, never()).prepareCheckout(companyId, userId, planId, "idem-2");
    }

    @Test
    void createCheckout_doesNotActivatePlanWhenPayosIsDisabled() {
        UUID paymentId = UUID.randomUUID();
        PaymentRow pending = new PaymentRow(
                paymentId, companyId, planId, 700000000002L, 1_490_000L,
                "pending", null, null,
                "MJ-700000000002", "Growth", "VND"
        );
        when(persistenceService.prepareCheckout(companyId, userId, planId, "idem-3"))
                .thenReturn(pending);
        when(persistenceService.findById(paymentId)).thenReturn(Optional.of(pending));
        when(payosGatewayClient.createPaymentLink(700000000002L, 1_490_000L, "Plan-700000000002"))
                .thenThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "PayOS disabled"));

        assertThatThrownBy(() -> billingService.createCheckout(
                userId, new CheckoutRequest(companyId, planId, "idem-3")))
                .isInstanceOf(ResponseStatusException.class)
                .extracting("status")
                .isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);

        verify(persistenceService, never()).storeCheckoutLink(paymentId, "https://pay.payos.vn/web/xyz", "link-2");
    }
}
