package com.matchajob.billing.controller;

import com.matchajob.billing.dto.*;
import com.matchajob.billing.service.BillingService;
import com.matchajob.security.SecurityUtils;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@Tag(name = "Billing & Subscriptions", description = "Employer recruitment subscription plans, upgrades, renewal lifecycle, and invoices")
@RestController
@RequestMapping("/v1/billing")
@RequiredArgsConstructor
public class BillingController {

    private final BillingService billingService;

    @Operation(summary = "List public recruitment plans", description = "Returns standard plan catalog and feature limits.")
    @GetMapping("/plans")
    public ResponseEntity<List<PlanDto>> getPublicPlans() {
        return ResponseEntity.ok(billingService.getPublicPlans());
    }

    @Operation(
            summary = "Get current company subscription overview",
            description = "Returns active plan (defaults to Starter for new companies), quota usage, renewal state, and real invoices.",
            security = @SecurityRequirement(name = "BearerAuth")
    )
    @GetMapping("/subscription")
    @PreAuthorize("hasRole('EMPLOYER')")
    public ResponseEntity<SubscriptionOverviewResponse> getSubscription(Authentication authentication) {
        UUID userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(billingService.getSubscriptionOverview(userId));
    }

    @Operation(
            summary = "Upgrade employer subscription to a higher tier",
            description = "Upgrades to Growth or Scale immediately, records a real invoice, and rejects direct downgrades.",
            security = @SecurityRequirement(name = "BearerAuth")
    )
    @PostMapping("/upgrade")
    @PreAuthorize("hasRole('EMPLOYER')")
    public ResponseEntity<SubscriptionOverviewResponse> upgrade(
            Authentication authentication,
            @Valid @RequestBody UpgradePlanRequest request
    ) {
        UUID userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(billingService.upgradePlan(userId, request));
    }

    @Operation(
            summary = "Cancel automatic renewal at period end",
            description = "Disables auto-renewal while preserving full paid plan benefits until currentPeriodEnd.",
            security = @SecurityRequirement(name = "BearerAuth")
    )
    @PostMapping("/cancel-renewal")
    @PreAuthorize("hasRole('EMPLOYER')")
    public ResponseEntity<SubscriptionOverviewResponse> cancelRenewal(
            Authentication authentication,
            @Valid @RequestBody(required = false) CancelRenewalRequest request
    ) {
        UUID userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(billingService.cancelAutoRenewal(userId, request));
    }

    @Operation(
            summary = "Resume automatic renewal before period end",
            description = "Re-enables automatic renewal for a paid subscription whose renewal was previously cancelled.",
            security = @SecurityRequirement(name = "BearerAuth")
    )
    @PostMapping("/resume-renewal")
    @PreAuthorize("hasRole('EMPLOYER')")
    public ResponseEntity<SubscriptionOverviewResponse> resumeRenewal(Authentication authentication) {
        UUID userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(billingService.resumeAutoRenewal(userId));
    }
}
