package com.matchajob.billing.repository;

import com.matchajob.billing.model.BillingInvoice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface BillingInvoiceRepository extends JpaRepository<BillingInvoice, UUID> {
    List<BillingInvoice> findByCompanyIdOrderByIssuedAtDesc(UUID companyId);
}
