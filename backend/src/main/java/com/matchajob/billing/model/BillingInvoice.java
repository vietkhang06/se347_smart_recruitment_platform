package com.matchajob.billing.model;

import jakarta.persistence.*;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.UUID;

@Data
@Entity
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Table(name = "billing_invoices")
public class BillingInvoice {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "invoice_code", nullable = false, unique = true, length = 40)
    private String invoiceCode;

    @Column(name = "company_id", nullable = false)
    private UUID companyId;

    @Column(name = "plan_code", nullable = false, length = 20)
    private String planCode;

    @Column(name = "plan_name", nullable = false, length = 60)
    private String planName;

    @Builder.Default
    @Column(name = "billing_cycle", nullable = false, length = 20)
    private String billingCycle = "monthly";

    @Column(name = "amount_vnd", nullable = false)
    private Long amountVnd;

    @Builder.Default
    @Column(name = "payment_method", nullable = false, length = 30)
    private String paymentMethod = "qr";

    @Builder.Default
    @Column(name = "status", nullable = false, length = 20)
    private String status = "paid";

    @Column(name = "period_start")
    private Instant periodStart;

    @Column(name = "period_end")
    private Instant periodEnd;

    @Builder.Default
    @Column(name = "issued_at", nullable = false, updatable = false)
    private Instant issuedAt = Instant.now();

    @PrePersist
    protected void onCreate() {
        if (this.issuedAt == null) this.issuedAt = Instant.now();
        if (this.billingCycle == null) this.billingCycle = "monthly";
        if (this.paymentMethod == null) this.paymentMethod = "qr";
        if (this.status == null) this.status = "paid";
    }
}
