package com.matchajob.billing.model;

import java.util.List;
import java.util.Locale;

public enum PlanCatalog {

    STARTER(
            "starter",
            "Starter",
            0,
            0L,
            0L,
            2,
            30,
            1,
            "Miễn phí mặc định cho doanh nghiệp mới đăng ký",
            List.of(
                    "2 tin tuyển dụng đang hoạt động",
                    "30 hồ sơ ứng tuyển/tháng",
                    "1 thành viên quản trị HR",
                    "Quản lý quy trình tuyển dụng cơ bản"
            )
    ),
    GROWTH(
            "growth",
            "Growth",
            1,
            1_490_000L,
            14_304_000L,
            15,
            500,
            5,
            "Phù hợp doanh nghiệp đang mở rộng đội ngũ nhanh",
            List.of(
                    "15 tin tuyển dụng đang hoạt động",
                    "500 hồ sơ ứng tuyển/tháng",
                    "5 thành viên HR cộng tác",
                    "Chấm điểm & xếp hạng CV bằng AI",
                    "Báo cáo phân tích tuyển dụng nâng cao"
            )
    ),
    SCALE(
            "scale",
            "Scale",
            2,
            4_990_000L,
            47_904_000L,
            999,
            9999,
            25,
            "Giải pháp toàn diện cho tập đoàn & quy mô lớn",
            List.of(
                    "Không giới hạn tin tuyển dụng hoạt động",
                    "Kho ứng viên & mở hồ sơ mở rộng không giới hạn",
                    "Tối đa 25 thành viên & phân quyền nâng cao",
                    "Xếp hạng AI không giới hạn & xuất báo cáo",
                    "Hỗ trợ ưu tiên 24/7 & chuyên viên đồng hành"
            )
    );

    private final String code;
    private final String displayName;
    private final int tierRank;
    private final long monthlyPriceVnd;
    private final long yearlyPriceVnd;
    private final int activeJobsQuota;
    private final int monthlyCandidatesQuota;
    private final int memberQuota;
    private final String tagline;
    private final List<String> features;

    PlanCatalog(
            String code,
            String displayName,
            int tierRank,
            long monthlyPriceVnd,
            long yearlyPriceVnd,
            int activeJobsQuota,
            int monthlyCandidatesQuota,
            int memberQuota,
            String tagline,
            List<String> features
    ) {
        this.code = code;
        this.displayName = displayName;
        this.tierRank = tierRank;
        this.monthlyPriceVnd = monthlyPriceVnd;
        this.yearlyPriceVnd = yearlyPriceVnd;
        this.activeJobsQuota = activeJobsQuota;
        this.monthlyCandidatesQuota = monthlyCandidatesQuota;
        this.memberQuota = memberQuota;
        this.tagline = tagline;
        this.features = features;
    }

    public String getCode() {
        return code;
    }

    public String getDisplayName() {
        return displayName;
    }

    public int getTierRank() {
        return tierRank;
    }

    public long getMonthlyPriceVnd() {
        return monthlyPriceVnd;
    }

    public long getYearlyPriceVnd() {
        return yearlyPriceVnd;
    }

    public int getActiveJobsQuota() {
        return activeJobsQuota;
    }

    public int getMonthlyCandidatesQuota() {
        return monthlyCandidatesQuota;
    }

    public int getMemberQuota() {
        return memberQuota;
    }

    public String getTagline() {
        return tagline;
    }

    public List<String> getFeatures() {
        return features;
    }

    public boolean isFree() {
        return tierRank == 0;
    }

    public long priceForCycle(String billingCycle) {
        if ("yearly".equalsIgnoreCase(billingCycle)) {
            return yearlyPriceVnd;
        }
        return monthlyPriceVnd;
    }

    public static PlanCatalog fromCode(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String normalized = raw.trim().toLowerCase(Locale.ROOT);
        for (PlanCatalog plan : values()) {
            if (plan.code.equals(normalized)) {
                return plan;
            }
        }
        return null;
    }
}
