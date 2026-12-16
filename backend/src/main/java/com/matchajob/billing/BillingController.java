package com.matchajob.billing;

import com.matchajob.billing.BillingDtos.Checkout;
import com.matchajob.billing.BillingDtos.CheckoutRequest;
import com.matchajob.billing.BillingDtos.PaymentStatus;
import com.matchajob.billing.BillingDtos.Summary;
import com.matchajob.security.SecurityUtils;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController("employerBillingController")
@RequestMapping("/v1/employer/billing")
@RequiredArgsConstructor
public class BillingController {
    private final BillingService billingService;

    @GetMapping("/summary")
    public ResponseEntity<Summary> getSummary(Authentication authentication, @RequestParam UUID companyId) {
        return ResponseEntity.ok(billingService.getSummary(
                SecurityUtils.extractUserId(authentication), companyId));
    }

    @PostMapping("/checkout")
    public ResponseEntity<Checkout> createCheckout(
            Authentication authentication,
            @Valid @RequestBody CheckoutRequest request) {
        return ResponseEntity.ok(billingService.createCheckout(
                SecurityUtils.extractUserId(authentication), request));
    }

    @GetMapping("/payments/{orderCode}")
    public ResponseEntity<PaymentStatus> getPaymentStatus(
            Authentication authentication,
            @RequestParam UUID companyId,
            @PathVariable long orderCode) {
        return ResponseEntity.ok(billingService.getPaymentStatus(
                SecurityUtils.extractUserId(authentication), companyId, orderCode));
    }

    @PostMapping("/payments/{orderCode}/reconcile")
    public ResponseEntity<PaymentStatus> reconcilePayment(
            Authentication authentication,
            @RequestParam UUID companyId,
            @PathVariable long orderCode) {
        return ResponseEntity.ok(billingService.reconcilePayment(
                SecurityUtils.extractUserId(authentication), companyId, orderCode));
    }
}
