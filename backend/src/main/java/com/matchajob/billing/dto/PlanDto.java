package com.matchajob.billing.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PlanDto {
    private String code;
    private String name;
    private int tierRank;
    private long monthlyPriceVnd;
    private long yearlyPriceVnd;
    private int activeJobsQuota;
    private int monthlyCandidatesQuota;
    private int memberQuota;
    private String tagline;
    private List<String> features;
    private boolean current;
    private boolean canUpgrade;
    private boolean lowerTier;
}
