package com.matchajob.billing.service;

import com.matchajob.api.recruitment.repository.JobRepository;
import com.matchajob.application.repository.ApplicationRepository;
import com.matchajob.billing.dto.*;
import com.matchajob.billing.exception.BillingOperationException;
import com.matchajob.billing.model.BillingInvoice;
import com.matchajob.billing.model.CompanySubscription;
import com.matchajob.billing.repository.BillingInvoiceRepository;
import com.matchajob.billing.repository.CompanySubscriptionRepository;
import com.matchajob.user.dto.CompanySummaryResponse;
import com.matchajob.user.repository.CompanyMemberRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class BillingServiceTest {

    @Mock private CompanySubscriptionRepository subscriptionRepository;
    @Mock private BillingInvoiceRepository invoiceRepository;
    @Mock private CompanyMemberRepository companyMemberRepository;
    @Mock private JobRepository jobRepository;
    @Mock private ApplicationRepository applicationRepository;

    private BillingService billingService;
    private UUID userId;
    private UUID companyId;
    private CompanySummaryResponse company;

    @BeforeEach
    void setUp() {
        billingService = new BillingService(
                subscriptionRepository,
                invoiceRepository,
                companyMemberRepository,
                jobRepository,
                applicationRepository
        );
        userId = UUID.randomUUID();
        companyId = UUID.randomUUID();
        company = new CompanySummaryResponse(companyId, "Matcha Tech", "owner");
    }

    @Test
    @DisplayName("1. Newly registered employer defaults to free Starter plan with zero fake invoices")
    void newCompany_defaultsToStarter() {
        when(companyMemberRepository.findActiveCompanySummariesByUserId(userId)).thenReturn(List.of(company));
        when(subscriptionRepository.findByCompanyId(companyId)).thenReturn(Optional.empty());
        when(jobRepository.countActiveJobsByCompanyId(eq(companyId), any())).thenReturn(0L);
        when(applicationRepository.countMonthlyApplicationsByCompanyId(eq(companyId), any())).thenReturn(0L);
        when(companyMemberRepository.findByCompanyId(companyId)).thenReturn(Collections.emptyList());
        when(invoiceRepository.findByCompanyIdOrderByIssuedAtDesc(companyId)).thenReturn(Collections.emptyList());

        SubscriptionOverviewResponse overview = billingService.getSubscriptionOverview(userId);

        assertThat(overview.getPlanCode()).isEqualTo("starter");
        assertThat(overview.getPlanName()).isEqualTo("Starter");
        assertThat(overview.isAutoRenew()).isFalse();
        assertThat(overview.isCanCancelRenewal()).isFalse();
        assertThat(overview.getInvoices()).isEmpty();
        assertThat(overview.getPlans()).anySatisfy(p -> {
            assertThat(p.getCode()).isEqualTo("starter");
            assertThat(p.isCurrent()).isTrue();
            assertThat(p.isCanUpgrade()).isFalse();
        });
        assertThat(overview.getPlans()).anySatisfy(p -> {
            assertThat(p.getCode()).isEqualTo("growth");
            assertThat(p.isCurrent()).isFalse();
            assertThat(p.isCanUpgrade()).isTrue();
        });
    }

    @Test
    @DisplayName("2. Upgrade Starter -> Growth persists subscription & invoice, and blocks direct downgrade to Starter")
    void upgradeToGrowth_andRejectDirectDowngrade() {
        when(companyMemberRepository.findActiveCompanySummariesByUserId(userId)).thenReturn(List.of(company));
        when(subscriptionRepository.findByCompanyId(companyId)).thenReturn(Optional.empty());
        when(subscriptionRepository.save(any(CompanySubscription.class))).thenAnswer(inv -> inv.getArgument(0));
        when(invoiceRepository.save(any(BillingInvoice.class))).thenAnswer(inv -> inv.getArgument(0));
        when(jobRepository.countActiveJobsByCompanyId(eq(companyId), any())).thenReturn(1L);
        when(applicationRepository.countMonthlyApplicationsByCompanyId(eq(companyId), any())).thenReturn(4L);
        when(companyMemberRepository.findByCompanyId(companyId)).thenReturn(Collections.emptyList());
        when(invoiceRepository.findByCompanyIdOrderByIssuedAtDesc(companyId)).thenReturn(List.of(
                BillingInvoice.builder()
                        .id(UUID.randomUUID())
                        .invoiceCode("MJ-202611-123456")
                        .companyId(companyId)
                        .planCode("growth")
                        .planName("Growth")
                        .amountVnd(1_490_000L)
                        .paymentMethod("qr")
                        .status("paid")
                        .issuedAt(Instant.now())
                        .build()
        ));

        // Reject if policy checkbox not accepted
        assertThatThrownBy(() -> billingService.upgradePlan(
                userId,
                UpgradePlanRequest.builder().planCode("growth").paymentMethod("qr").acceptedPolicy(false).build()
        )).isInstanceOf(BillingOperationException.class)
          .extracting("errorCode").isEqualTo("POLICY_ACCEPTANCE_REQUIRED");

        // Valid upgrade
        SubscriptionOverviewResponse upgraded = billingService.upgradePlan(
                userId,
                UpgradePlanRequest.builder().planCode("growth").billingCycle("monthly").paymentMethod("qr").acceptedPolicy(true).build()
        );
        assertThat(upgraded.getPlanCode()).isEqualTo("growth");
        assertThat(upgraded.isAutoRenew()).isTrue();
        assertThat(upgraded.isCanCancelRenewal()).isTrue();
        assertThat(upgraded.getInvoices()).hasSize(1);
        assertThat(upgraded.getPlans()).anySatisfy(p -> {
            assertThat(p.getCode()).isEqualTo("starter");
            assertThat(p.isLowerTier()).isTrue();
            assertThat(p.isCanUpgrade()).isFalse();
        });

        // Now simulate Growth active -> attempting downgrade to Starter MUST fail with DOWNGRADE_NOT_ALLOWED
        CompanySubscription activeGrowth = CompanySubscription.builder()
                .companyId(companyId)
                .planCode("growth")
                .status("active")
                .autoRenew(true)
                .currentPeriodStart(Instant.now())
                .currentPeriodEnd(Instant.now().plus(30, ChronoUnit.DAYS))
                .build();
        when(subscriptionRepository.findByCompanyId(companyId)).thenReturn(Optional.of(activeGrowth));

        assertThatThrownBy(() -> billingService.upgradePlan(
                userId,
                UpgradePlanRequest.builder().planCode("starter").paymentMethod("qr").acceptedPolicy(true).build()
        )).isInstanceOf(BillingOperationException.class)
          .extracting("errorCode").isEqualTo("DOWNGRADE_NOT_ALLOWED");
    }

    @Test
    @DisplayName("3. Cancel auto-renewal keeps Growth active until period end; expired cancelled plan reverts to Starter")
    void cancelRenewal_keepsPlanUntilExpiry_andRevertsAfterExpiry() {
        Instant futureEnd = Instant.now().plus(20, ChronoUnit.DAYS);
        CompanySubscription growthSub = CompanySubscription.builder()
                .companyId(companyId)
                .planCode("growth")
                .status("active")
                .autoRenew(true)
                .billingCycle("monthly")
                .currentPeriodStart(Instant.now().minus(10, ChronoUnit.DAYS))
                .currentPeriodEnd(futureEnd)
                .build();

        when(companyMemberRepository.findActiveCompanySummariesByUserId(userId)).thenReturn(List.of(company));
        when(subscriptionRepository.findByCompanyId(companyId)).thenReturn(Optional.of(growthSub));
        when(subscriptionRepository.save(any(CompanySubscription.class))).thenAnswer(inv -> inv.getArgument(0));
        when(jobRepository.countActiveJobsByCompanyId(eq(companyId), any())).thenReturn(3L);
        when(applicationRepository.countMonthlyApplicationsByCompanyId(eq(companyId), any())).thenReturn(12L);
        when(companyMemberRepository.findByCompanyId(companyId)).thenReturn(Collections.emptyList());
        when(invoiceRepository.findByCompanyIdOrderByIssuedAtDesc(companyId)).thenReturn(Collections.emptyList());

        SubscriptionOverviewResponse cancelled = billingService.cancelAutoRenewal(
                userId,
                CancelRenewalRequest.builder().reason("Tạm dừng tuyển dụng").build()
        );

        assertThat(cancelled.getPlanCode()).isEqualTo("growth");
        assertThat(cancelled.getStatus()).isEqualTo("cancelled_at_period_end");
        assertThat(cancelled.isAutoRenew()).isFalse();
        assertThat(cancelled.getCurrentPeriodEnd()).isEqualTo(futureEnd);
        assertThat(cancelled.isCanResumeRenewal()).isTrue();
        assertThat(cancelled.isCanCancelRenewal()).isFalse();

        // Resume renewal restores autoRenew = true
        SubscriptionOverviewResponse resumed = billingService.resumeAutoRenewal(userId);
        assertThat(resumed.getPlanCode()).isEqualTo("growth");
        assertThat(resumed.getStatus()).isEqualTo("active");
        assertThat(resumed.isAutoRenew()).isTrue();

        // When a cancelled paid subscription's currentPeriodEnd is in the past -> reverts to Starter automatically
        growthSub.setAutoRenew(false);
        growthSub.setStatus("cancelled_at_period_end");
        growthSub.setCurrentPeriodEnd(Instant.now().minus(1, ChronoUnit.HOURS));

        SubscriptionOverviewResponse afterExpiry = billingService.getSubscriptionOverview(userId);
        assertThat(afterExpiry.getPlanCode()).isEqualTo("starter");
        assertThat(afterExpiry.getStatus()).isEqualTo("active");
        assertThat(afterExpiry.isAutoRenew()).isFalse();
    }
}
