package com.matchajob.user.service;

import com.matchajob.auth.exception.AccountSuspendedException;
import com.matchajob.media.model.MediaAsset;
import com.matchajob.media.service.MediaService;
import com.matchajob.security.ResourceOwnershipService;
import com.matchajob.user.dto.CompanyResponse;
import com.matchajob.user.dto.CompanySummaryResponse;
import com.matchajob.user.dto.CreateCompanyRequest;
import com.matchajob.user.dto.UpdateCompanyRequest;
import com.matchajob.user.exception.DuplicateTaxCodeException;
import com.matchajob.user.exception.EmployerRoleRequiredException;
import com.matchajob.user.exception.UserNotAuthenticatedException;
import com.matchajob.user.exception.UserNotFoundException;
import com.matchajob.user.model.Company;
import com.matchajob.user.model.CompanyMember;
import com.matchajob.user.model.User;
import com.matchajob.user.repository.CompanyMemberRepository;
import com.matchajob.user.repository.CompanyRepository;
import com.matchajob.user.repository.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Slf4j
@Service
public class CompanyService {

    private final CompanyRepository companyRepository;
    private final CompanyMemberRepository companyMemberRepository;
    private final UserRepository userRepository;
    private final ResourceOwnershipService resourceOwnershipService;
    private final JdbcClient jdbcClient;
    private final MediaService mediaService;

    public CompanyService(
            CompanyRepository companyRepository,
            CompanyMemberRepository companyMemberRepository,
            UserRepository userRepository,
            ResourceOwnershipService resourceOwnershipService,
            JdbcClient jdbcClient
    ) {
        this(companyRepository, companyMemberRepository, userRepository, resourceOwnershipService, jdbcClient, null);
    }

    @Autowired
    public CompanyService(
            CompanyRepository companyRepository,
            CompanyMemberRepository companyMemberRepository,
            UserRepository userRepository,
            ResourceOwnershipService resourceOwnershipService,
            JdbcClient jdbcClient,
            @Autowired(required = false) MediaService mediaService
    ) {
        this.companyRepository = companyRepository;
        this.companyMemberRepository = companyMemberRepository;
        this.userRepository = userRepository;
        this.resourceOwnershipService = resourceOwnershipService;
        this.jdbcClient = jdbcClient;
        this.mediaService = mediaService;
    }

    @Transactional(readOnly = true)
    public CompanyResponse getCompanyById(UUID id) {
        if (id == null) {
            throw new IllegalArgumentException("Company ID cannot be null");
        }
        Company company = companyRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Company not found with id: " + id));

        if (company.getDeletedAt() != null) {
            throw new IllegalArgumentException("Company has been deleted: " + id);
        }

        List<String> perks = jdbcClient.sql("SELECT perk FROM company_perks WHERE company_id = ? ORDER BY sort_order ASC, id ASC")
                .param(id)
                .query(String.class)
                .list();

        return CompanyResponse.fromEntity(company, perks);
    }

    @Transactional(readOnly = true)
    public CompanyResponse getEmployerCompany(UUID userId) {
        if (userId == null) {
            throw new UserNotFoundException("User ID cannot be null");
        }

        UUID companyId = jdbcClient.sql("""
                SELECT c.id FROM companies c
                WHERE c.deleted_at IS NULL
                  AND (
                    c.owner_id = ?
                    OR EXISTS (
                      SELECT 1 FROM company_members cm
                      WHERE cm.company_id = c.id AND cm.user_id = ?
                    )
                  )
                ORDER BY c.created_at ASC
                LIMIT 1
                """)
                .params(userId, userId)
                .query(UUID.class)
                .optional()
                .orElseThrow(() -> new IllegalArgumentException("No company found for employer user: " + userId));

        return getCompanyById(companyId);
    }

    /**
     * Lists every active company the employer owns or is a member of.
     * Scoped strictly to the authenticated user — no client-supplied owner filter.
     */
    @Transactional(readOnly = true)
    public List<CompanySummaryResponse> getEmployerCompanies(UUID userId) {
        if (userId == null) {
            throw new UserNotAuthenticatedException("Full authentication is required to access this resource");
        }
        List<CompanySummaryResponse> summaries = companyMemberRepository.findActiveCompanySummariesByUserId(userId);
        return summaries != null ? summaries : List.of();
    }

    @Transactional(rollbackFor = Exception.class)
    public CompanyResponse updateCompany(UUID userId, UUID companyId, UpdateCompanyRequest request) {
        return updateCompany(userId, companyId, request, false);
    }

    @Transactional(rollbackFor = Exception.class)
    public CompanyResponse updateCompany(UUID userId, UUID companyId, UpdateCompanyRequest request, boolean partial) {
        if (companyId == null) {
            throw new IllegalArgumentException("Company ID cannot be null");
        }
        if (request == null) {
            throw new IllegalArgumentException("Update payload cannot be null");
        }

        // Ownership is mandatory: a null principal must never bypass the tenant check.
        if (userId == null) {
            throw new UserNotAuthenticatedException("Full authentication is required to access this resource");
        }
        resourceOwnershipService.checkEmployerCompanyOwnership(userId, companyId);

        Company company = companyRepository.findById(companyId)
                .orElseThrow(() -> new IllegalArgumentException("Company not found with id: " + companyId));

        if (company.getDeletedAt() != null) {
            throw new IllegalArgumentException("Company has been deleted: " + companyId);
        }

        if (!partial || request.hasField("name")) {
            String trimmedName = trimToNull(request.getName());
            if (trimmedName == null) {
                throw new IllegalArgumentException("Company name is required");
            }
            company.setName(trimmedName);
        }

        if (!partial || request.hasField("tax_code")) {
            String newTax = trimToNull(request.getTaxCode());
            if (newTax != null && !newTax.equalsIgnoreCase(company.getTaxCode())) {
                if (companyRepository.existsByTaxCode(newTax)) {
                    throw new DuplicateTaxCodeException("Company with tax code " + newTax + " already exists");
                }
                company.setTaxCode(newTax);
            } else if (newTax == null && (!partial || request.hasField("tax_code"))) {
                company.setTaxCode(null);
            }
        }

        if (!partial || request.hasField("short_name")) {
            company.setShortName(trimToNull(request.getShortName()));
        }
        if (!partial || request.hasField("industry")) {
            company.setIndustry(trimToNull(request.getIndustry()));
        }
        if (!partial || request.hasField("size")) {
            company.setSize(trimToNull(request.getSize()));
        }
        if (!partial || request.hasField("location")) {
            company.setLocation(trimToNull(request.getLocation()));
        }
        if (!partial || request.hasField("address")) {
            company.setAddress(trimToNull(request.getAddress()));
        }
        if (!partial || request.hasField("website")) {
            company.setWebsite(trimToNull(request.getWebsite()));
        }
        if (!partial || request.hasField("email")) {
            company.setEmail(trimToNull(request.getEmail()));
        }
        if (!partial || request.hasField("phone")) {
            company.setPhone(trimToNull(request.getPhone()));
        }
        if (!partial || request.hasField("about") || request.hasField("description")) {
            company.setAbout(request.resolveAbout());
        }

        UUID previousLogoMediaId = company.getLogoMediaId();
        UUID replacedLogoToDelete = null;
        if (request.hasField("logo_media_id") && request.getLogoMediaId() != null) {
            if (mediaService == null) {
                throw new IllegalStateException("Media service is not configured");
            }
            MediaAsset asset = mediaService.resolveOwnedCompanyMedia(
                    userId, companyId, request.getLogoMediaId(), MediaService.TYPE_COMPANY_LOGO);
            if (previousLogoMediaId != null && !previousLogoMediaId.equals(asset.getId())) {
                replacedLogoToDelete = previousLogoMediaId;
            }
            company.setLogoMediaId(asset.getId());
            company.setLogoUrl(asset.getPublicUrl());
        } else if (request.hasField("logo_url") || (!partial && request.getLogoUrl() != null)) {
            if (previousLogoMediaId != null) {
                replacedLogoToDelete = previousLogoMediaId;
            }
            company.setLogoUrl(trimToNull(request.getLogoUrl()));
            company.setLogoMediaId(null);
        } else if (request.hasField("logo_media_id")) {
            if (previousLogoMediaId != null) {
                replacedLogoToDelete = previousLogoMediaId;
            }
            company.setLogoMediaId(null);
            company.setLogoUrl(null);
        }

        UUID previousCoverMediaId = company.getCoverMediaId();
        UUID replacedCoverToDelete = null;
        if (request.hasField("cover_media_id") && request.getCoverMediaId() != null) {
            if (mediaService == null) {
                throw new IllegalStateException("Media service is not configured");
            }
            MediaAsset asset = mediaService.resolveOwnedCompanyMedia(
                    userId, companyId, request.getCoverMediaId(), MediaService.TYPE_COMPANY_COVER);
            if (previousCoverMediaId != null && !previousCoverMediaId.equals(asset.getId())) {
                replacedCoverToDelete = previousCoverMediaId;
            }
            company.setCoverMediaId(asset.getId());
            company.setCoverImageUrl(asset.getPublicUrl());
        } else if (request.hasField("cover_image_url") || (!partial && request.getCoverImageUrl() != null)) {
            if (previousCoverMediaId != null) {
                replacedCoverToDelete = previousCoverMediaId;
            }
            company.setCoverImageUrl(trimToNull(request.getCoverImageUrl()));
            company.setCoverMediaId(null);
        } else if (request.hasField("cover_media_id")) {
            if (previousCoverMediaId != null) {
                replacedCoverToDelete = previousCoverMediaId;
            }
            company.setCoverMediaId(null);
            company.setCoverImageUrl(null);
        }

        if (replacedLogoToDelete != null && mediaService != null) {
            mediaService.softDeleteMedia(replacedLogoToDelete);
        }
        if (replacedCoverToDelete != null && mediaService != null) {
            mediaService.softDeleteMedia(replacedCoverToDelete);
        }

        company.setUpdatedAt(Instant.now());

        Company savedCompany = companyRepository.saveAndFlush(company);

        if ((!partial && request.getPerks() != null) || (partial && request.hasField("perks") && request.getPerks() != null)) {
            jdbcClient.sql("DELETE FROM company_perks WHERE company_id = ?")
                    .param(companyId)
                    .update();

            short sortOrder = 1;
            for (String p : request.getPerks()) {
                if (p != null && !p.trim().isEmpty()) {
                    jdbcClient.sql("INSERT INTO company_perks (id, company_id, perk, sort_order) VALUES (?, ?, ?, ?)")
                            .params(UUID.randomUUID(), companyId, p.trim(), sortOrder++)
                            .update();
                }
            }
        }

        List<String> perks = jdbcClient.sql("SELECT perk FROM company_perks WHERE company_id = ? ORDER BY sort_order ASC, id ASC")
                .param(companyId)
                .query(String.class)
                .list();

        log.info("Updated company {} (userId: {})", companyId, userId);
        return CompanyResponse.fromEntity(savedCompany, perks);
    }

    @Transactional(rollbackFor = Exception.class)
    public CompanyResponse createCompany(UUID userId, CreateCompanyRequest request) {
        if (userId == null) {
            throw new UserNotFoundException("User ID cannot be null");
        }

        User user = userRepository.findById(userId)
                .orElseThrow(() -> new UserNotFoundException("User not found with id: " + userId));

        if (user.getDeletedAt() != null) {
            throw new UserNotFoundException("User has been deleted");
        }

        if ("suspended".equalsIgnoreCase(user.getStatus())) {
            throw new AccountSuspendedException("Account has been suspended");
        }

        if (!"employer".equalsIgnoreCase(user.getRole())) {
            throw new EmployerRoleRequiredException("Only users with role EMPLOYER are permitted to create a company");
        }

        String taxCode = trimToNull(request.getTaxCode());
        if (taxCode != null && companyRepository.existsByTaxCode(taxCode)) {
            throw new DuplicateTaxCodeException("Company with tax code " + taxCode + " already exists");
        }

        Company company = Company.builder()
                .ownerId(userId)
                .name(request.getName().trim())
                .shortName(trimToNull(request.getShortName()))
                .logoUrl(trimToNull(request.getLogoUrl()))
                .coverImageUrl(trimToNull(request.getCoverImageUrl()))
                .industry(trimToNull(request.getIndustry()))
                .size(trimToNull(request.getSize()))
                .location(trimToNull(request.getLocation()))
                .address(trimToNull(request.getAddress()))
                .website(trimToNull(request.getWebsite()))
                .email(trimToNull(request.getEmail()))
                .phone(trimToNull(request.getPhone()))
                .taxCode(taxCode)
                .isVerified(false)
                .about(trimToNull(request.getAbout()))
                .build();

        Company savedCompany;
        try {
            savedCompany = companyRepository.saveAndFlush(company);
        } catch (DataIntegrityViolationException ex) {
            if (isTaxCodeUniqueViolation(ex)) {
                throw new DuplicateTaxCodeException("Company with tax code " + taxCode + " already exists");
            }
            throw ex;
        }

        CompanyMember ownerMembership = CompanyMember.builder()
                .companyId(savedCompany.getId())
                .userId(userId)
                .role("owner")
                .joinedAt(Instant.now())
                .build();

        companyMemberRepository.saveAndFlush(ownerMembership);

        log.info("Created company {} with owner membership for user {}", savedCompany.getId(), userId);

        return CompanyResponse.fromEntity(savedCompany);
    }

    private boolean isTaxCodeUniqueViolation(DataIntegrityViolationException ex) {
        String constraintName = extractConstraintName(ex);
        return "uq_companies_tax_code".equalsIgnoreCase(constraintName);
    }

    private String extractConstraintName(DataIntegrityViolationException ex) {
        Throwable current = ex;
        while (current != null) {
            if (current instanceof org.hibernate.exception.ConstraintViolationException cve) {
                if (cve.getConstraintName() != null) {
                    return cve.getConstraintName();
                }
            }
            try {
                var method = current.getClass().getMethod("getServerErrorMessage");
                Object sem = method.invoke(current);
                if (sem != null) {
                    var getConstraintMethod = sem.getClass().getMethod("getConstraint");
                    Object constraint = getConstraintMethod.invoke(sem);
                    if (constraint != null) {
                        return constraint.toString();
                    }
                }
            } catch (Exception ignored) {
            }
            current = current.getCause();
        }
        return null;
    }

    private String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
