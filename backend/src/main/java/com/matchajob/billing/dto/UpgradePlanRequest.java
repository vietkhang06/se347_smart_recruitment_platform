package com.matchajob.billing.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UpgradePlanRequest {

    @NotBlank(message = "Plan code is required")
    @Pattern(regexp = "^(?i)(starter|growth|scale)$", message = "Plan code must be one of: starter, growth, scale")
    private String planCode;

    @Pattern(regexp = "^(?i)(monthly|yearly)$", message = "Billing cycle must be monthly or yearly")
    @Builder.Default
    private String billingCycle = "monthly";

    @NotBlank(message = "Payment method is required")
    @Pattern(regexp = "^(?i)(qr|card|invoice)$", message = "Payment method must be qr, card, or invoice")
    @Builder.Default
    private String paymentMethod = "qr";

    @Builder.Default
    private Boolean acceptedPolicy = false;
}
