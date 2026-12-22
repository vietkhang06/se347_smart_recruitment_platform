package com.matchajob.user.repository;

import com.matchajob.user.model.Company;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface CompanyRepository extends JpaRepository<Company, UUID> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<Company> findForProfileUpdateById(UUID id);

    List<Company> findByOwnerId(UUID ownerId);

    Optional<Company> findByTaxCode(String taxCode);

    boolean existsByTaxCode(String taxCode);
}
