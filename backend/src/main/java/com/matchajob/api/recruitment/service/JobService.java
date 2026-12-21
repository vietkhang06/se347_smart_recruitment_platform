package com.matchajob.api.recruitment.service;

import com.matchajob.api.recruitment.dto.*;
import com.matchajob.api.recruitment.exception.JobNotFoundException;
import com.matchajob.api.recruitment.model.Category;
import com.matchajob.api.recruitment.model.Job;
import com.matchajob.api.recruitment.model.JobSkill;
import com.matchajob.api.recruitment.model.Skill;
import com.matchajob.api.recruitment.model.enums.JobStatus;
import com.matchajob.api.recruitment.repository.CategoryRepository;
import com.matchajob.api.recruitment.repository.JobRepository;
import com.matchajob.api.recruitment.repository.JobSpecification;
import com.matchajob.api.recruitment.repository.SkillRepository;
import com.matchajob.api.recruitment.util.ExperienceLabelNormalizer;
import com.matchajob.billing.BillingQuotaService;
import com.matchajob.common.time.VietnamDatePolicy;
import com.matchajob.matching.service.JobEmbeddingService;
import com.matchajob.security.ResourceOwnershipService;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.text.Normalizer;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;
import java.util.regex.Pattern;

@Service
public class JobService {

    private static final Pattern DIACRITICS_PATTERN =
            Pattern.compile("\\p{InCombiningDiacriticalMarks}+");
    private static final int MAX_SLUG_COUNTER = 100;
    private static final int MAX_PAGE_SIZE = 50;
    private static final int DEFAULT_PAGE_SIZE = 10;
    private static final Sort EMPLOYER_DEFAULT_SORT =
            Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by(Sort.Direction.DESC, "id"));

    private final JobRepository jobRepository;
    private final CategoryRepository categoryRepository;
    private final SkillRepository skillRepository;
    private final ResourceOwnershipService resourceOwnershipService;
    private final JobEmbeddingService jobEmbeddingService;
    private final BillingQuotaService billingQuotaService;

    public JobService(JobRepository jobRepository, CategoryRepository categoryRepository,
                      SkillRepository skillRepository, ResourceOwnershipService resourceOwnershipService) {
        this(jobRepository, categoryRepository, skillRepository, resourceOwnershipService, null, null);
    }

    public JobService(JobRepository jobRepository, CategoryRepository categoryRepository,
                      SkillRepository skillRepository, ResourceOwnershipService resourceOwnershipService,
                      JobEmbeddingService jobEmbeddingService) {
        this(jobRepository, categoryRepository, skillRepository, resourceOwnershipService, jobEmbeddingService, null);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public JobService(JobRepository jobRepository, CategoryRepository categoryRepository,
                      SkillRepository skillRepository, ResourceOwnershipService resourceOwnershipService,
                      JobEmbeddingService jobEmbeddingService, BillingQuotaService billingQuotaService) {
        this.jobRepository = jobRepository;
        this.categoryRepository = categoryRepository;
        this.skillRepository = skillRepository;
        this.resourceOwnershipService = resourceOwnershipService;
        this.jobEmbeddingService = jobEmbeddingService;
        this.billingQuotaService = billingQuotaService;
    }

    @Transactional(readOnly = true)
    public PageResponse<JobSummaryResponse> searchJobs(JobSearchCriteria criteria) {
        // Public search mặc định chỉ lấy active jobs nếu không truyền status
        if (criteria.getStatus() == null || criteria.getStatus().isBlank()) {
            criteria.setStatus(JobStatus.ACTIVE.getValue());
        }

        // salary_desc applies explicit NULLS LAST + id DESC inside JobSpecification
        // because Spring Data JPA 3.3.x QueryUtils.toJpaOrder ignores Sort.Order.nullsLast().
        String normalizedSort = criteria.getSortBy() == null ? "" : criteria.getSortBy().trim().toLowerCase();
        Sort sort = "salary_desc".equals(normalizedSort) ? Sort.unsorted() : resolveSort(normalizedSort);
        Pageable pageable = safePageable(criteria.getPage(), criteria.getSize(), sort);

        Specification<Job> spec = JobSpecification.build(criteria);
        Page<Job> jobPage = jobRepository.findAll(spec, pageable);

        return toSummaryPage(jobPage);
    }

    @Transactional(readOnly = true)
    public JobDetailResponse getJobDetail(UUID id) {
        Job job = jobRepository.findByIdAndDeletedAtIsNull(id)
                .orElseThrow(() -> new JobNotFoundException(id));
        return toDetailResponse(job);
    }

    @Transactional(readOnly = true)
    public PageResponse<JobSummaryResponse> getEmployerJobs(UUID companyId, String status, int page, int size) {
        Pageable pageable = safePageable(page, size, EMPLOYER_DEFAULT_SORT);

        Page<Job> jobPage;
        if (status != null && !status.isBlank() && !"all".equalsIgnoreCase(status)) {
            jobPage = jobRepository.findByCompanyIdAndStatusAndDeletedAtIsNull(companyId, status.toLowerCase(), pageable);
        } else {
            jobPage = jobRepository.findByCompanyIdAndDeletedAtIsNull(companyId, pageable);
        }

        return toSummaryPage(jobPage);
    }

    @Transactional(readOnly = true)
    public PageResponse<JobSummaryResponse> getEmployerJobs(UUID userId, UUID companyId, String status, int page, int size) {
        if (companyId != null) {
            resourceOwnershipService.checkEmployerCompanyOwnership(userId, companyId);
            return getEmployerJobs(companyId, status, page, size);
        }

        List<UUID> companyIds = resourceOwnershipService.getEmployerCompanyIds(userId);
        if (companyIds.isEmpty()) {
            int safeSize = safeSize(size);
            return PageResponse.<JobSummaryResponse>builder()
                    .content(Collections.emptyList())
                    .page(0)
                    .size(safeSize)
                    .totalElements(0)
                    .totalPages(0)
                    .last(true)
                    .build();
        }

        Pageable pageable = safePageable(page, size, EMPLOYER_DEFAULT_SORT);

        Page<Job> jobPage;
        if (status != null && !status.isBlank() && !"all".equalsIgnoreCase(status)) {
            jobPage = jobRepository.findByCompanyIdInAndStatusAndDeletedAtIsNull(companyIds, status.toLowerCase(), pageable);
        } else {
            jobPage = jobRepository.findByCompanyIdInAndDeletedAtIsNull(companyIds, pageable);
        }

        return toSummaryPage(jobPage);
    }

    public void validateDeadlineForActiveJob(LocalDate deadline) {
        if (deadline == null) {
            throw new IllegalArgumentException("Hạn nộp hồ sơ không được để trống khi đăng tin tuyển dụng");
        }
        LocalDate minAllowed = VietnamDatePolicy.todayVn().plusDays(7);
        if (deadline.isBefore(minAllowed)) {
            throw new IllegalArgumentException(
                    "Hạn nộp hồ sơ (" + deadline + ") phải tối thiểu 7 ngày kể từ ngày đăng tin (từ ngày " + minAllowed + " trở đi)"
            );
        }
    }

    @Transactional
    public JobDetailResponse createJob(JobCreateRequest request) {
        Category category = null;
        if (request.getCategoryId() != null) {
            category = categoryRepository.findById(request.getCategoryId()).orElse(null);
        }
        if (category == null) {
            category = categoryRepository.findByDeletedAtIsNullOrderBySortOrderAscNameAsc().stream().findFirst().orElse(null);
        }

        String rawStatus = request.getStatus() != null && !request.getStatus().isBlank()
                ? request.getStatus().toLowerCase().trim()
                : JobStatus.DRAFT.getValue();

        String status = normalizeStatus(rawStatus);

        if (JobStatus.ACTIVE.getValue().equals(status)) {
            validateDeadlineForActiveJob(request.getDeadline());
        }

        UUID companyUuid = request.getCompanyId();
        if (companyUuid == null) {
            throw new IllegalArgumentException("Company ID is required to create a job");
        }
        if (JobStatus.ACTIVE.getValue().equals(status)) {
            reserveActiveJobQuota(companyUuid);
        }

        String salaryMode = request.getSalaryMode() != null ? request.getSalaryMode().toLowerCase() : "negotiable";
        Long salaryMin = request.getSalaryMin();
        Long salaryMax = request.getSalaryMax();
        if ("range".equals(salaryMode)) {
            if (salaryMin == null && salaryMax == null) {
                salaryMode = "negotiable";
            } else if (salaryMin != null && salaryMax == null) {
                salaryMode = "single";
            }
        } else if ("from".equals(salaryMode) || "under".equals(salaryMode)) {
            salaryMode = "single";
        }

        Job job = Job.builder()
                .companyId(companyUuid)
                .category(category)
                .createdBy(request.getCreatedBy())
                .title(request.getTitle())
                .slug(generateUniqueSlug(request.getTitle()))
                .department(request.getDepartment())
                .level(request.getLevel() != null ? request.getLevel().toLowerCase() : null)
                .workType(request.getWorkType() != null ? request.getWorkType().toLowerCase() : "full_time")
                .location(request.getLocation())
                .address(request.getAddress())
                .mapLink(request.getMapLink())
                .salaryMode(salaryMode)
                .salaryMin(salaryMin)
                .salaryMax(salaryMax)
                .salaryCurrency(request.getSalaryCurrency() != null ? request.getSalaryCurrency() : "VND")
                .experience(ExperienceLabelNormalizer.normalize(request.getExperience()))
                .description(request.getDescription())
                .requirements(request.getRequirements())
                .benefits(request.getBenefits())
                .schedule(request.getSchedule())
                .summaryIndustry(request.getSummaryIndustry())
                .summaryRequired(request.getSummaryRequired())
                .summaryPreferred(request.getSummaryPreferred())
                .status(status)
                .postedAt(JobStatus.ACTIVE.getValue().equalsIgnoreCase(status) ? Instant.now() : null)
                .deadline(request.getDeadline())
                .build();

        attachSkills(job, request.getSkills());

        Job savedJob = jobRepository.saveAndFlush(job);
        triggerJobEmbedding(savedJob);
        return toDetailResponse(savedJob);
    }

    @Transactional
    public JobDetailResponse createJob(UUID userId, JobCreateRequest request) {
        UUID companyUuid = request.getCompanyId();
        if (companyUuid == null) {
            List<UUID> companyIds = resourceOwnershipService.getEmployerCompanyIds(userId);
            if (!companyIds.isEmpty()) {
                companyUuid = companyIds.get(0);
                request.setCompanyId(companyUuid);
            } else {
                throw new IllegalArgumentException("Tài khoản chưa được liên kết với công ty nào để đăng tin");
            }
        } else {
            resourceOwnershipService.checkEmployerCompanyOwnership(userId, companyUuid);
        }
        request.setCreatedBy(userId);
        return createJob(request);
    }

    @Transactional
    public JobDetailResponse updateJob(JobUpdateRequest request) {
        throw new UnsupportedOperationException("Job ID is required");
    }

    @Transactional
    public JobDetailResponse updateJob(UUID id, JobUpdateRequest request) {
        Job job = jobRepository.findByIdAndDeletedAtIsNull(id)
                .orElseThrow(() -> new JobNotFoundException(id));

        if (request.getCategoryId() != null) {
            Category category = categoryRepository.findById(request.getCategoryId()).orElse(null);
            job.setCategory(category);
        }

        if (request.getTitle() != null && !request.getTitle().isBlank()) {
            job.setTitle(request.getTitle());
        }
        if (request.getDepartment() != null) job.setDepartment(request.getDepartment());
        if (request.getLevel() != null) job.setLevel(request.getLevel().toLowerCase());
        if (request.getWorkType() != null) job.setWorkType(request.getWorkType().toLowerCase());
        if (request.getLocation() != null) job.setLocation(request.getLocation());
        if (request.getAddress() != null) job.setAddress(request.getAddress());
        if (request.getSalaryMode() != null) {
            String sm = request.getSalaryMode().toLowerCase();
            if ("from".equals(sm) || "under".equals(sm)) sm = "single";
            job.setSalaryMode(sm);
        }
        if (request.getSalaryMin() != null) job.setSalaryMin(request.getSalaryMin());
        if (request.getSalaryMax() != null) job.setSalaryMax(request.getSalaryMax());
        if ("range".equals(job.getSalaryMode()) && job.getSalaryMin() != null && job.getSalaryMax() == null) {
            job.setSalaryMode("single");
        } else if ("range".equals(job.getSalaryMode()) && job.getSalaryMin() == null && job.getSalaryMax() == null) {
            job.setSalaryMode("negotiable");
        }
        if (request.getSalaryCurrency() != null) job.setSalaryCurrency(request.getSalaryCurrency());
        if (request.getExperience() != null) job.setExperience(ExperienceLabelNormalizer.normalize(request.getExperience()));
        if (request.getDescription() != null) job.setDescription(request.getDescription());
        if (request.getRequirements() != null) job.setRequirements(request.getRequirements());
        if (request.getBenefits() != null) job.setBenefits(request.getBenefits());
        if (request.getSchedule() != null) job.setSchedule(request.getSchedule());
        if (request.getSummaryIndustry() != null) job.setSummaryIndustry(request.getSummaryIndustry());
        if (request.getSummaryRequired() != null) job.setSummaryRequired(request.getSummaryRequired());
        if (request.getSummaryPreferred() != null) job.setSummaryPreferred(request.getSummaryPreferred());
        if (request.getDeadline() != null) {
            if (JobStatus.ACTIVE.getValue().equalsIgnoreCase(job.getStatus())) {
                validateDeadlineForActiveJob(request.getDeadline());
            }
            job.setDeadline(request.getDeadline());
        }

        job.setUpdatedAt(Instant.now());

        if (request.getSkills() != null) {
            job.getJobSkills().clear();
            attachSkills(job, request.getSkills());
        }

        Job savedJob = jobRepository.saveAndFlush(job);
        triggerJobEmbedding(savedJob);
        return toDetailResponse(savedJob);
    }

    @Transactional
    public JobDetailResponse updateJob(UUID userId, UUID id, JobUpdateRequest request) {
        resourceOwnershipService.checkEmployerJobOwnership(userId, id);
        return updateJob(id, request);
    }

    @Transactional
    public JobDetailResponse updateJobStatus(UUID id, String newStatus) {
        Job job = jobRepository.findByIdAndDeletedAtIsNull(id)
                .orElseThrow(() -> new JobNotFoundException(id));

        String normalized = newStatus != null ? newStatus.toLowerCase().trim() : "";
        String resolvedStatus = normalizeStatus(normalized);
        JobStatus statusEnum = JobStatus.fromValue(resolvedStatus);

        // Vòng đời tin đăng: Khi chuyển sang ACTIVE (đăng mới, mở lại, tiếp tục tuyển)
        if (statusEnum == JobStatus.ACTIVE) {
            validateDeadlineForActiveJob(job.getDeadline());
            if (job.getPostedAt() == null) {
                job.setPostedAt(Instant.now());
            }
        }
        boolean wasActive = JobStatus.ACTIVE.getValue().equalsIgnoreCase(job.getStatus());
        if (statusEnum == JobStatus.ACTIVE && !wasActive) {
            reserveActiveJobQuota(job.getCompanyId());
        } else if (wasActive && statusEnum != JobStatus.ACTIVE && billingQuotaService != null) {
            billingQuotaService.releaseActiveJob(job.getCompanyId());
        }

        job.setStatus(statusEnum.getValue());
        job.setUpdatedAt(Instant.now());

        Job savedJob = jobRepository.saveAndFlush(job);
        if (statusEnum == JobStatus.ACTIVE) {
            triggerJobEmbedding(savedJob);
        }
        return toDetailResponse(savedJob);
    }

    @Transactional
    public JobDetailResponse updateJobStatus(UUID userId, UUID id, String newStatus) {
        resourceOwnershipService.checkEmployerJobOwnership(userId, id);
        return updateJobStatus(id, newStatus);
    }

    @Transactional
    public void deleteJob(UUID id) {
        Job job = jobRepository.findByIdAndDeletedAtIsNull(id)
                .orElseThrow(() -> new JobNotFoundException(id));
        if (JobStatus.ACTIVE.getValue().equalsIgnoreCase(job.getStatus()) && billingQuotaService != null) {
            billingQuotaService.releaseActiveJob(job.getCompanyId());
        }
        job.setDeletedAt(Instant.now());
        jobRepository.saveAndFlush(job);
        triggerJobEmbeddingDeletion(id);
    }

    @Transactional
    public void deleteJob(UUID userId, UUID id) {
        resourceOwnershipService.checkEmployerJobOwnership(userId, id);
        deleteJob(id);
    }

    private void attachSkills(Job job, List<JobCreateRequest.JobSkillItem> skillItems) {
        if (skillItems == null || skillItems.isEmpty()) return;

        for (JobCreateRequest.JobSkillItem item : skillItems) {
            Skill resolvedSkill = null;
            if (item.getSkillId() != null) {
                resolvedSkill = skillRepository.findById(item.getSkillId()).orElse(null);
            }

            if (resolvedSkill == null && item.getSkillName() != null && !item.getSkillName().isBlank()) {
                resolvedSkill = skillRepository.findByNameIgnoreCase(item.getSkillName().trim()).orElse(null);
            }
            if (resolvedSkill != null) {
                JobSkill jobSkill = new JobSkill(job, resolvedSkill, item.getIsRequired());
                job.getJobSkills().add(jobSkill);
            }
        }
    }

    private void reserveActiveJobQuota(UUID companyId) {
        if (billingQuotaService != null) {
            billingQuotaService.reserveActiveJob(companyId);
        }
    }

    private Sort resolveSort(String sortBy) {
        if (sortBy == null) {
            return Sort.by(Sort.Direction.DESC, "postedAt").and(Sort.by(Sort.Direction.DESC, "id"));
        }

        return switch (sortBy.toLowerCase()) {
            case "salary_desc" -> Sort.by(Sort.Order.desc("salaryMax").nullsLast(), Sort.Order.desc("id"));
            case "title_asc" -> Sort.by(Sort.Direction.ASC, "title").and(Sort.by(Sort.Direction.ASC, "id"));
            case "new", "postedat_desc" -> Sort.by(Sort.Direction.DESC, "postedAt").and(Sort.by(Sort.Direction.DESC, "id"));
            default -> Sort.by(Sort.Direction.DESC, "createdAt").and(Sort.by(Sort.Direction.DESC, "id"));
        };
    }

    private PageResponse<JobSummaryResponse> toSummaryPage(Page<Job> jobs) {
        Map<UUID, String> companyNames = companyNamesFor(jobs.getContent());
        Map<UUID, List<String>> skillNames = skillNamesFor(jobs.getContent());
        return PageResponse.from(jobs.map(job ->
                JobSummaryResponse.from(
                        job,
                        companyNames.get(job.getId()),
                        skillNames.getOrDefault(job.getId(), List.of()))));
    }

    private JobDetailResponse toDetailResponse(Job job) {
        String companyName = companyNamesFor(List.of(job)).get(job.getId());
        return JobDetailResponse.from(job, companyName);
    }

    private Map<UUID, String> companyNamesFor(List<Job> jobs) {
        List<UUID> jobIds = jobs.stream()
                .map(Job::getId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        if (jobIds.isEmpty()) {
            return Map.of();
        }
        Map<UUID, String> names = new HashMap<>();
        for (Object[] row : jobRepository.findCompanyNamesByJobIds(jobIds)) {
            if (row[0] instanceof UUID jobId && row[1] instanceof String name) {
                names.put(jobId, name);
            }
        }
        return names;
    }

    private Map<UUID, List<String>> skillNamesFor(List<Job> jobs) {
        List<UUID> jobIds = jobs.stream()
                .map(Job::getId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        if (jobIds.isEmpty()) {
            return Map.of();
        }
        Map<UUID, List<String>> skillsByJob = new HashMap<>();
        for (Object[] row : jobRepository.findSkillNamesByJobIds(jobIds)) {
            if (row[0] instanceof UUID jobId && row[1] instanceof String skillName) {
                skillsByJob.computeIfAbsent(jobId, ignored -> new ArrayList<>()).add(skillName);
            }
        }
        return skillsByJob;
    }

    private String generateUniqueSlug(String title) {
        if (title == null || title.isBlank()) {
            return UUID.randomUUID().toString();
        }
        String normalized = Normalizer.normalize(title, Normalizer.Form.NFD);
        String base = DIACRITICS_PATTERN.matcher(normalized).replaceAll("")
                .toLowerCase()
                .replaceAll("[đĐ]", "d")
                .replaceAll("[^a-z0-9\\s-]", "")
                .trim()
                .replaceAll("\\s+", "-");

        if (base.isEmpty()) {
            return UUID.randomUUID().toString();
        }

        String slug = base;
        int counter = 1;
        while (jobRepository.existsBySlug(slug)) {
            if (counter > MAX_SLUG_COUNTER) {
                // Fallback: append random suffix to guarantee uniqueness
                slug = base + "-" + UUID.randomUUID().toString().substring(0, 8);
                break;
            }
            slug = base + "-" + counter++;
        }
        return slug;
    }

    /**
     * Normalize Vietnamese and English status strings to canonical JobStatus values.
     */
    private String normalizeStatus(String raw) {
        if (raw == null || raw.isBlank()) return JobStatus.DRAFT.getValue();
        return switch (raw) {
            case "active", "đang tuyển" -> JobStatus.ACTIVE.getValue();
            case "paused", "tạm dừng"   -> JobStatus.PAUSED.getValue();
            case "closed", "đã đóng"    -> JobStatus.CLOSED.getValue();
            case "pending"              -> JobStatus.PENDING.getValue();
            case "draft", "bản nháp"    -> JobStatus.DRAFT.getValue();
            default                     -> raw; // let JobStatus.fromValue validate
        };
    }

    private static int safeSize(int size) {
        return size > 0 ? Math.min(size, MAX_PAGE_SIZE) : DEFAULT_PAGE_SIZE;
    }

    private static Pageable safePageable(int page, int size, Sort sort) {
        return PageRequest.of(Math.max(0, page), safeSize(size), sort);
    }

    private void triggerJobEmbedding(Job job) {
        if (jobEmbeddingService == null || job == null) {
            return;
        }
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    jobEmbeddingService.generateAndSaveJobEmbedding(job);
                }
            });
        } else {
            jobEmbeddingService.generateAndSaveJobEmbedding(job);
        }
    }

    private void triggerJobEmbeddingDeletion(UUID jobId) {
        if (jobEmbeddingService == null || jobId == null) {
            return;
        }
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    jobEmbeddingService.deleteJobEmbedding(jobId);
                }
            });
        } else {
            jobEmbeddingService.deleteJobEmbedding(jobId);
        }
    }
}
