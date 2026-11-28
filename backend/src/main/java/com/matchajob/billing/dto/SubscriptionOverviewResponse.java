package com.matchajob.billing.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SubscriptionOverviewResponse {
    private UUID companyId;
    private String companyName;
    private String planCode;
    private String planName;
    private int tierRank;
    private String status;
    private boolean autoRenew;
    private String billingCycle;
    private Instant currentPeriodStart;
    private Instant currentPeriodEnd;
    private Instant cancelledAt;
    private String cancelReason;
    private boolean canCancelRenewal;
    private boolean canResumeRenewal;
    private int activeJobsUsed;
    private int activeJobsQuota;
    private int monthlyApplicationsUsed;
    private int monthlyCandidatesQuota;
    private int teamMembersUsed;
    private int memberQuota;
    private List<PlanDto> plans;
    private List<InvoiceDto> invoices;
}
