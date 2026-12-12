package com.matchajob.billing;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class BillingDtos {
    private BillingDtos() {}

    public record Plan(UUID id, String name, long price, String currency, String period, int quota,
                       List<String> features, boolean current) {}

    public record Invoice(String invoiceNumber, String planName, long amount, String currency,
                          String status, Instant issuedAt, Instant paidAt) {}

    public record Summary(List<Plan> plans, int activeJobsCount, int quota, List<Invoice> invoices) {}

    public record CheckoutRequest(
            @NotNull UUID companyId,
            @NotNull UUID planId,
            @NotBlank @Size(max = 100) String idempotencyKey) {}

    public record Checkout(long orderCode, String status, String checkoutUrl, String invoiceNumber,
                           long amount, String currency, String planName) {}

    public record PaymentStatus(long orderCode, String status, String checkoutUrl, String invoiceNumber,
                                long amount, String currency, String planName) {}

    record PlanRow(UUID id, String name, long price, String currency, String period, int quota,
                   String features, boolean current) {}

    record InvoiceRow(String invoiceNumber, String planName, long amount, String currency, String status,
                      Instant issuedAt, Instant paidAt) {}

    record PaymentRow(UUID id, UUID companyId, UUID planId, long orderCode, long amount, String status,
                      String checkoutUrl, String paymentLinkId, String invoiceNumber, String planName,
                      String currency) {}
}
