package com.matchajob.billing.repository;

import com.matchajob.billing.model.CompanySubscription;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.UUID;

@Repository
public interface CompanySubscriptionRepository extends JpaRepository<CompanySubscription, UUID> {
    Optional<CompanySubscription> findByCompanyId(UUID companyId);
}
