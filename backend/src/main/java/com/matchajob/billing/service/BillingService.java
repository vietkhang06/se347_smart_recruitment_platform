package com.matchajob.billing.service;

import com.matchajob.api.recruitment.repository.JobRepository;
import com.matchajob.application.repository.ApplicationRepository;
import com.matchajob.billing.dto.*;
import com.matchajob.billing.exception.BillingOperationException;
import com.matchajob.billing.model.BillingInvoice;
import com.matchajob.billing.model.CompanySubscription;
import com.matchajob.billing.model.PlanCatalog;
import com.matchajob.billing.repository.BillingInvoiceRepository;
import com.matchajob.billing.repository.CompanySubscriptionRepository;
import com.matchajob.user.dto.CompanySummaryResponse;
import com.matchajob.user.repository.CompanyMemberRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class BillingService {

    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter INVOICE_MONTH_FORMAT = DateTimeFormatter.ofPattern("yyyyMM");
    private static final SecureRandom RANDOM = new SecureRandom();

    private final CompanySubscriptionRepository subscriptionRepository;
    private final BillingInvoiceRepository invoiceRepository;
    private final CompanyMemberRepository companyMemberRepository;
    private final JobRepository jobRepository;
    private final ApplicationRepository applicationRepository;

    @Autowired(required = false)
    private JdbcClient jdbcClient;

    @Transactional(readOnly = true)
    public List<PlanDto> getPublicPlans() {
        return buildPlanDtos(PlanCatalog.STARTER, false);
    }

    @Transactional
    public SubscriptionOverviewResponse getSubscriptionOverview(UUID userId) {
        CompanySummaryResponse company = resolvePrimaryCompanyOrNull(userId);
        if (company == null) {
            return buildDefaultStarterOverview(null, null);
        }

        CompanySubscription subscription = loadAndReconcileSubscription(company.getId());
        return mapOverview(company, resolveUnifiedSubscription(company.getId(), subscription));
    }

    private CompanySubscription resolveUnifiedSubscription(UUID companyId, CompanySubscription fallback) {
        if (jdbcClient == null) {
            return fallback;
        }
        return jdbcClient.sql("""
                SELECT LOWER(plan.name) AS plan_code, LOWER(plan.period) AS plan_period,
                       sub.started_at, sub.expires_at
                FROM company_subscriptions sub
                JOIN billing_plans plan ON plan.id = sub.plan_id
                WHERE sub.company_id = ?
                  AND sub.status = 'active'
                  AND (sub.expires_at IS NULL OR sub.expires_at > now())
                ORDER BY sub.started_at DESC, sub.id DESC
                LIMIT 1
                """)
                .param(companyId)
                .query((rs, rowNum) -> {
                    PlanCatalog verifiedPlan = PlanCatalog.fromCode(rs.getString("plan_code"));
                    if (verifiedPlan == null) {
                        return fallback;
                    }
                    String rawPeriod = rs.getString("plan_period");
                    String cycle = ("year".equals(rawPeriod) || "yearly".equals(rawPeriod) || "annual".equals(rawPeriod))
                            ? "yearly" : "monthly";
                    boolean sameFallbackPlan = fallback != null && verifiedPlan.getCode().equalsIgnoreCase(fallback.getPlanCode());
                    String status = (sameFallbackPlan && "cancelled_at_period_end".equalsIgnoreCase(fallback.getStatus()))
                            ? fallback.getStatus() : "active";
                    return CompanySubscription.builder()
                            .id(fallback != null ? fallback.getId() : null)
                            .companyId(companyId)
                            .planCode(verifiedPlan.getCode())
                            .status(status)
                            .autoRenew(sameFallbackPlan && Boolean.TRUE.equals(fallback.getAutoRenew()))
                            .billingCycle(cycle)
                            .currentPeriodStart(rs.getTimestamp("started_at") != null
                                    ? rs.getTimestamp("started_at").toInstant()
                                    : (fallback != null ? fallback.getCurrentPeriodStart() : null))
                            .currentPeriodEnd(rs.getTimestamp("expires_at") != null
                                    ? rs.getTimestamp("expires_at").toInstant()
                                    : (fallback != null ? fallback.getCurrentPeriodEnd() : null))
                            .cancelledAt(sameFallbackPlan ? fallback.getCancelledAt() : null)
                            .cancelReason(sameFallbackPlan ? fallback.getCancelReason() : null)
                            .build();
                })
                .optional()
                .orElse(fallback);
    }

    @Transactional
    public SubscriptionOverviewResponse upgradePlan(UUID userId, UpgradePlanRequest request) {
        if (request == null) {
            throw new BillingOperationException(
                    HttpStatus.BAD_REQUEST,
                    "INVALID_BILLING_REQUEST",
                    "Invalid Request",
                    "Yêu cầu nâng cấp gói không hợp lệ."
            );
        }
        if (!Boolean.TRUE.equals(request.getAcceptedPolicy())) {
            throw new BillingOperationException(
                    HttpStatus.BAD_REQUEST,
                    "POLICY_ACCEPTANCE_REQUIRED",
                    "Policy Acceptance Required",
                    "Vui lòng xác nhận đồng ý với Chính sách Gói dịch vụ, Thanh toán & Hủy gia hạn trước khi tiếp tục."
            );
        }

        PlanCatalog targetPlan = PlanCatalog.fromCode(request.getPlanCode());
        if (targetPlan == null) {
            throw new BillingOperationException(
                    HttpStatus.BAD_REQUEST,
                    "INVALID_PLAN_CODE",
                    "Invalid Plan",
                    "Gói dịch vụ không hợp lệ."
            );
        }

        String cycle = normalizeCycle(request.getBillingCycle());
        String paymentMethod = normalizePaymentMethod(request.getPaymentMethod());

        CompanySummaryResponse company = requirePrimaryCompany(userId);
        CompanySubscription subscription = loadAndReconcileSubscription(company.getId());
        PlanCatalog currentPlan = resolveEffectivePlan(subscription);

        // Enforce strict upgrade-only policy: NO direct downgrade!
        if (targetPlan.getTierRank() < currentPlan.getTierRank()) {
            throw new BillingOperationException(
                    HttpStatus.BAD_REQUEST,
                    "DOWNGRADE_NOT_ALLOWED",
                    "Downgrade Not Allowed",
                    "Hệ thống không hỗ trợ hạ trực tiếp xuống gói thấp hơn. Bạn có thể hủy gia hạn tự động để tiếp tục dùng trọn quyền lợi gói hiện tại đến hết chu kỳ, sau đó tài khoản sẽ tự động chuyển về gói Starter."
            );
        }

        if (targetPlan == currentPlan) {
            throw new BillingOperationException(
                    HttpStatus.CONFLICT,
                    "ALREADY_ON_PLAN",
                    "Plan Already Active",
                    targetPlan.isFree()
                            ? "Doanh nghiệp của bạn đang sử dụng gói Starter miễn phí."
                            : "Doanh nghiệp của bạn hiện đang sử dụng gói " + targetPlan.getDisplayName() + "."
            );
        }

        // Paid plan upgrades must go through PayOS checkout (/v1/employer/billing/checkout)
        // and can only be activated after webhook/reconciliation payment verification.
        throw new BillingOperationException(
                HttpStatus.BAD_REQUEST,
                "PAYMENT_VERIFICATION_REQUIRED",
                "Payment Verification Required",
                "Nâng cấp gói trả phí yêu cầu thanh toán qua cổng PayOS. Hệ thống chỉ kích hoạt gói sau khi xác nhận thanh toán thành công."
        );
    }

    @Transactional
    public SubscriptionOverviewResponse cancelAutoRenewal(UUID userId, CancelRenewalRequest request) {
        CompanySummaryResponse company = requirePrimaryCompany(userId);
        CompanySubscription persisted = loadAndReconcileSubscription(company.getId());
        CompanySubscription unified = resolveUnifiedSubscription(company.getId(), persisted);
        PlanCatalog currentPlan = resolveEffectivePlan(unified);

        if (currentPlan.isFree() || unified == null) {
            throw new BillingOperationException(
                    HttpStatus.BAD_REQUEST,
                    "FREE_PLAN_NO_RENEWAL",
                    "No Active Renewal",
                    "Gói Starter miễn phí không có chu kỳ gia hạn tự động để hủy."
            );
        }

        CompanySubscription subscription = persisted != null ? persisted : CompanySubscription.builder()
                .companyId(company.getId())
                .planCode(unified.getPlanCode())
                .billingCycle(unified.getBillingCycle())
                .currentPeriodStart(unified.getCurrentPeriodStart())
                .currentPeriodEnd(unified.getCurrentPeriodEnd())
                .build();
        subscription.setPlanCode(unified.getPlanCode());
        subscription.setBillingCycle(unified.getBillingCycle());
        subscription.setCurrentPeriodStart(unified.getCurrentPeriodStart());
        subscription.setCurrentPeriodEnd(unified.getCurrentPeriodEnd());

        if (!"cancelled_at_period_end".equalsIgnoreCase(subscription.getStatus())) {
            Instant now = Instant.now();
            subscription.setAutoRenew(false);
            subscription.setStatus("cancelled_at_period_end");
            subscription.setCancelledAt(now);
            String reason = request != null && request.getReason() != null ? request.getReason().trim() : null;
            subscription.setCancelReason(reason != null && !reason.isEmpty() ? reason : null);
            subscription.setUpdatedAt(now);
            subscription = subscriptionRepository.save(subscription);

            log.info("Company {} cancelled auto-renewal for plan {} (remains active until {})",
                    company.getId(), currentPlan.getCode(), subscription.getCurrentPeriodEnd());
        }

        return mapOverview(company, subscription);
    }

    @Transactional
    public SubscriptionOverviewResponse resumeAutoRenewal(UUID userId) {
        CompanySummaryResponse company = requirePrimaryCompany(userId);
        CompanySubscription persisted = loadAndReconcileSubscription(company.getId());
        CompanySubscription unified = resolveUnifiedSubscription(company.getId(), persisted);
        PlanCatalog currentPlan = resolveEffectivePlan(unified);

        if (currentPlan.isFree() || unified == null) {
            throw new BillingOperationException(
                    HttpStatus.BAD_REQUEST,
                    "FREE_PLAN_NO_RENEWAL",
                    "No Paid Plan",
                    "Gói Starter miễn phí không cần bật gia hạn tự động."
            );
        }

        Instant now = Instant.now();
        if (unified.getCurrentPeriodEnd() != null && unified.getCurrentPeriodEnd().isBefore(now)) {
            throw new BillingOperationException(
                    HttpStatus.BAD_REQUEST,
                    "SUBSCRIPTION_EXPIRED",
                    "Subscription Expired",
                    "Chu kỳ gói đã kết thúc. Vui lòng chọn nâng cấp gói mới."
            );
        }

        CompanySubscription subscription = persisted != null ? persisted : CompanySubscription.builder()
                .companyId(company.getId())
                .build();
        subscription.setPlanCode(unified.getPlanCode());
        subscription.setBillingCycle(unified.getBillingCycle());
        subscription.setCurrentPeriodStart(unified.getCurrentPeriodStart());
        subscription.setCurrentPeriodEnd(unified.getCurrentPeriodEnd());
        subscription.setAutoRenew(true);
        subscription.setStatus("active");
        subscription.setCancelledAt(null);
        subscription.setCancelReason(null);
        subscription.setUpdatedAt(now);
        subscription = subscriptionRepository.save(subscription);

        log.info("Company {} resumed auto-renewal for plan {}", company.getId(), currentPlan.getCode());

        return mapOverview(company, subscription);
    }

    /**
     * Loads the company's subscription row and automatically transitions expired non-renewing
     * paid plans back to the free Starter tier.
     */
    private CompanySubscription loadAndReconcileSubscription(UUID companyId) {
        CompanySubscription subscription = subscriptionRepository.findByCompanyId(companyId).orElse(null);
        if (subscription == null) {
            return null;
        }

        PlanCatalog plan = PlanCatalog.fromCode(subscription.getPlanCode());
        Instant now = Instant.now();

        if (plan != null && !plan.isFree()
                && subscription.getCurrentPeriodEnd() != null
                && subscription.getCurrentPeriodEnd().isBefore(now)) {
            if (!Boolean.TRUE.equals(subscription.getAutoRenew())
                    || "cancelled_at_period_end".equalsIgnoreCase(subscription.getStatus())) {
                // Paid period has ended after user cancelled renewal -> revert to Starter
                subscription.setPlanCode(PlanCatalog.STARTER.getCode());
                subscription.setStatus("active");
                subscription.setAutoRenew(false);
                subscription.setBillingCycle("monthly");
                subscription.setCurrentPeriodStart(null);
                subscription.setCurrentPeriodEnd(null);
                subscription.setCancelledAt(null);
                subscription.setCancelReason(null);
                subscription.setUpdatedAt(now);
                subscription = subscriptionRepository.save(subscription);
                log.info("Company {} paid period ended; transitioned automatically back to Starter", companyId);
            }
        }
        return subscription;
    }

    private SubscriptionOverviewResponse mapOverview(CompanySummaryResponse company, CompanySubscription subscription) {
        PlanCatalog activePlan = resolveEffectivePlan(subscription);
        boolean isPaid = !activePlan.isFree() && subscription != null;
        boolean autoRenew = isPaid && Boolean.TRUE.equals(subscription.getAutoRenew());
        String status = isPaid ? subscription.getStatus() : "active";
        String billingCycle = isPaid ? subscription.getBillingCycle() : "monthly";

        LocalDate today = LocalDate.now(VN_ZONE);
        int activeJobsUsed = (int) jobRepository.countActiveJobsByCompanyId(company.getId(), today);

        Instant monthStart = ZonedDateTime.now(VN_ZONE)
                .withDayOfMonth(1)
                .truncatedTo(ChronoUnit.DAYS)
                .toInstant();
        int monthlyApplicationsUsed = (int) applicationRepository.countMonthlyApplicationsByCompanyId(company.getId(), monthStart);

        int teamMembersUsed = Math.max(1, companyMemberRepository.findByCompanyId(company.getId()).size());

        List<InvoiceDto> invoices = loadUnifiedInvoices(company.getId());

        boolean canCancelRenewal = isPaid && autoRenew && "active".equalsIgnoreCase(status);
        boolean canResumeRenewal = isPaid && !autoRenew && "cancelled_at_period_end".equalsIgnoreCase(status);

        return SubscriptionOverviewResponse.builder()
                .companyId(company.getId())
                .companyName(company.getName())
                .planCode(activePlan.getCode())
                .planName(activePlan.getDisplayName())
                .tierRank(activePlan.getTierRank())
                .status(status)
                .autoRenew(autoRenew)
                .billingCycle(billingCycle)
                .currentPeriodStart(isPaid ? subscription.getCurrentPeriodStart() : null)
                .currentPeriodEnd(isPaid ? subscription.getCurrentPeriodEnd() : null)
                .cancelledAt(isPaid ? subscription.getCancelledAt() : null)
                .cancelReason(isPaid ? subscription.getCancelReason() : null)
                .canCancelRenewal(canCancelRenewal)
                .canResumeRenewal(canResumeRenewal)
                .activeJobsUsed(activeJobsUsed)
                .activeJobsQuota(activePlan.getActiveJobsQuota())
                .monthlyApplicationsUsed(monthlyApplicationsUsed)
                .monthlyCandidatesQuota(activePlan.getMonthlyCandidatesQuota())
                .teamMembersUsed(teamMembersUsed)
                .memberQuota(activePlan.getMemberQuota())
                .plans(buildPlanDtos(activePlan, true))
                .invoices(invoices)
                .build();
    }

    private SubscriptionOverviewResponse buildDefaultStarterOverview(UUID companyId, String companyName) {
        PlanCatalog starter = PlanCatalog.STARTER;
        return SubscriptionOverviewResponse.builder()
                .companyId(companyId)
                .companyName(companyName)
                .planCode(starter.getCode())
                .planName(starter.getDisplayName())
                .tierRank(starter.getTierRank())
                .status("active")
                .autoRenew(false)
                .billingCycle("monthly")
                .canCancelRenewal(false)
                .canResumeRenewal(false)
                .activeJobsUsed(0)
                .activeJobsQuota(starter.getActiveJobsQuota())
                .monthlyApplicationsUsed(0)
                .monthlyCandidatesQuota(starter.getMonthlyCandidatesQuota())
                .teamMembersUsed(1)
                .memberQuota(starter.getMemberQuota())
                .plans(buildPlanDtos(starter, true))
                .invoices(Collections.emptyList())
                .build();
    }

    private List<PlanDto> buildPlanDtos(PlanCatalog activePlan, boolean includeCurrentState) {
        return Arrays.stream(PlanCatalog.values())
                .map(plan -> {
                    boolean isCurrent = includeCurrentState && plan == activePlan;
                    boolean canUpgrade = includeCurrentState
                            ? plan.getTierRank() > activePlan.getTierRank()
                            : !plan.isFree();
                    boolean lowerTier = includeCurrentState && plan.getTierRank() < activePlan.getTierRank();
                    return PlanDto.builder()
                            .code(plan.getCode())
                            .name(plan.getDisplayName())
                            .tierRank(plan.getTierRank())
                            .monthlyPriceVnd(plan.getMonthlyPriceVnd())
                            .yearlyPriceVnd(plan.getYearlyPriceVnd())
                            .activeJobsQuota(plan.getActiveJobsQuota())
                            .monthlyCandidatesQuota(plan.getMonthlyCandidatesQuota())
                            .memberQuota(plan.getMemberQuota())
                            .tagline(plan.getTagline())
                            .features(plan.getFeatures())
                            .current(isCurrent)
                            .canUpgrade(canUpgrade)
                            .lowerTier(lowerTier)
                            .build();
                })
                .toList();
    }

    private List<InvoiceDto> loadUnifiedInvoices(UUID companyId) {
        List<InvoiceDto> legacyInvoices = invoiceRepository.findByCompanyIdOrderByIssuedAtDesc(companyId)
                .stream()
                .map(this::mapInvoice)
                .toList();
        if (jdbcClient == null) {
            return legacyInvoices;
        }
        List<InvoiceDto> payosInvoices = jdbcClient.sql("""
                SELECT inv.id, inv.invoice_number, LOWER(plan.name) AS plan_code, plan.name AS plan_name,
                       LOWER(plan.period) AS plan_period, inv.amount, inv.status, inv.issued_at, inv.paid_at
                FROM billing_payment_invoices inv
                JOIN billing_plans plan ON plan.id = inv.plan_id
                WHERE inv.company_id = ?
                ORDER BY inv.issued_at DESC, inv.id DESC
                LIMIT 20
                """)
                .param(companyId)
                .query((rs, rowNum) -> {
                    String rawPeriod = rs.getString("plan_period");
                    String cycle = ("year".equals(rawPeriod) || "yearly".equals(rawPeriod) || "annual".equals(rawPeriod))
                            ? "yearly" : "monthly";
                    Instant issuedAt = rs.getTimestamp("issued_at").toInstant();
                    Instant paidAt = rs.getTimestamp("paid_at") != null ? rs.getTimestamp("paid_at").toInstant() : null;
                    Instant periodStart = paidAt != null ? paidAt : issuedAt;
                    Instant periodEnd = "yearly".equals(cycle)
                            ? periodStart.plus(365, ChronoUnit.DAYS)
                            : periodStart.plus(30, ChronoUnit.DAYS);
                    return InvoiceDto.builder()
                            .id(rs.getObject("id", UUID.class))
                            .invoiceCode(rs.getString("invoice_number"))
                            .planCode(rs.getString("plan_code"))
                            .planName(rs.getString("plan_name"))
                            .billingCycle(cycle)
                            .amountVnd(rs.getLong("amount"))
                            .paymentMethod("payos")
                            .status(rs.getString("status"))
                            .periodStart(periodStart)
                            .periodEnd("paid".equalsIgnoreCase(rs.getString("status")) ? periodEnd : null)
                            .issuedAt(issuedAt)
                            .build();
                })
                .list();

        if (legacyInvoices.isEmpty()) {
            return payosInvoices;
        }
        java.util.List<InvoiceDto> combined = new java.util.ArrayList<>(payosInvoices.size() + legacyInvoices.size());
        combined.addAll(payosInvoices);
        combined.addAll(legacyInvoices);
        combined.sort((a, b) -> {
            Instant ia = a.getIssuedAt() != null ? a.getIssuedAt() : Instant.EPOCH;
            Instant ib = b.getIssuedAt() != null ? b.getIssuedAt() : Instant.EPOCH;
            return ib.compareTo(ia);
        });
        return combined;
    }

    private InvoiceDto mapInvoice(BillingInvoice inv) {
        return InvoiceDto.builder()
                .id(inv.getId())
                .invoiceCode(inv.getInvoiceCode())
                .planCode(inv.getPlanCode())
                .planName(inv.getPlanName())
                .billingCycle(inv.getBillingCycle())
                .amountVnd(inv.getAmountVnd())
                .paymentMethod(inv.getPaymentMethod())
                .status(inv.getStatus())
                .periodStart(inv.getPeriodStart())
                .periodEnd(inv.getPeriodEnd())
                .issuedAt(inv.getIssuedAt())
                .build();
    }

    private PlanCatalog resolveEffectivePlan(CompanySubscription subscription) {
        if (subscription == null) {
            return PlanCatalog.STARTER;
        }
        PlanCatalog parsed = PlanCatalog.fromCode(subscription.getPlanCode());
        return parsed != null ? parsed : PlanCatalog.STARTER;
    }

    private CompanySummaryResponse resolvePrimaryCompanyOrNull(UUID userId) {
        List<CompanySummaryResponse> companies = companyMemberRepository.findActiveCompanySummariesByUserId(userId);
        if (companies == null || companies.isEmpty()) {
            return null;
        }
        return companies.get(0);
    }

    private CompanySummaryResponse requirePrimaryCompany(UUID userId) {
        CompanySummaryResponse company = resolvePrimaryCompanyOrNull(userId);
        if (company == null) {
            throw new BillingOperationException(
                    HttpStatus.BAD_REQUEST,
                    "COMPANY_PROFILE_REQUIRED",
                    "Company Required",
                    "Vui lòng hoàn tất hồ sơ doanh nghiệp trước khi thực hiện giao dịch gói dịch vụ."
            );
        }
        return company;
    }

    private String normalizeCycle(String raw) {
        if (raw != null && "yearly".equalsIgnoreCase(raw.trim())) {
            return "yearly";
        }
        return "monthly";
    }

    private String normalizePaymentMethod(String raw) {
        if (raw == null) return "qr";
        String lower = raw.trim().toLowerCase(Locale.ROOT);
        if ("card".equals(lower) || "invoice".equals(lower)) {
            return lower;
        }
        return "qr";
    }

    private String generateInvoiceCode(Instant now) {
        String ym = INVOICE_MONTH_FORMAT.format(now.atZone(VN_ZONE));
        int suffix = 100000 + RANDOM.nextInt(900000);
        return "MJ-" + ym + "-" + suffix;
    }
}
