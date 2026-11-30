package com.matchajob.billing.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class InvoiceDto {
    private UUID id;
    private String invoiceCode;
    private String planCode;
    private String planName;
    private String billingCycle;
    private long amountVnd;
    private String paymentMethod;
    private String status;
    private Instant periodStart;
    private Instant periodEnd;
    private Instant issuedAt;
}
