package com.matchajob.application.service;

import com.matchajob.application.dto.*;
import com.matchajob.application.model.ApplicationEntity;
import com.matchajob.application.model.ApplicationStage;
import com.matchajob.application.model.ApplicationStatusHistory;
import com.matchajob.application.repository.ApplicationRepository;
import com.matchajob.application.repository.ApplicationStatusHistoryRepository;
import com.matchajob.cv.model.ApplicationCvSnapshot;
import com.matchajob.cv.model.CvVersion;
import com.matchajob.cv.repository.ApplicationCvSnapshotRepository;
import com.matchajob.cv.repository.CvVersionRepository;
import com.matchajob.matching.model.MatchResult;
import com.matchajob.matching.repository.MatchResultRepository;
import com.matchajob.processing.model.ProcessingJob;
import com.matchajob.processing.service.ProcessingJobService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.common.time.VietnamDatePolicy;
import com.matchajob.security.ResourceOwnershipService;
import org.springframework.security.access.AccessDeniedException;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Core business service for the application workflow.
 * Handles: submission, stage transitions, history tracking, and candidate ranking.
 */
@Service
public class ApplicationService {

    private static final Logger log = LoggerFactory.getLogger(ApplicationService.class);
    private static final ObjectMapper BREAKDOWN_MAPPER = new ObjectMapper();
    private static final TypeReference<Map<String, Object>> BREAKDOWN_MAP_TYPE = new TypeReference<>() {};

    private final ApplicationRepository applicationRepository;
    private final ApplicationStatusHistoryRepository historyRepository;
    private final CvVersionRepository cvVersionRepository;
    private final ApplicationCvSnapshotRepository snapshotRepository;
    private final MatchResultRepository matchResultRepository;
    private final ProcessingJobService processingJobService;
    private final ApplicationStateMachine stateMachine;
    private final JdbcClient jdbcClient;
    private final ResourceOwnershipService resourceOwnershipService;
    private final Clock clock;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private ApplicationPipelineMetrics pipelineMetrics;

    void setPipelineMetrics(ApplicationPipelineMetrics pipelineMetrics) {
        this.pipelineMetrics = pipelineMetrics;
    }

    @org.springframework.beans.factory.annotation.Autowired
    public ApplicationService(
            ApplicationRepository applicationRepository,
            ApplicationStatusHistoryRepository historyRepository,
            CvVersionRepository cvVersionRepository,
            ApplicationCvSnapshotRepository snapshotRepository,
            MatchResultRepository matchResultRepository,
            ProcessingJobService processingJobService,
            ApplicationStateMachine stateMachine,
            JdbcClient jdbcClient,
            ResourceOwnershipService resourceOwnershipService) {
        this(applicationRepository, historyRepository, cvVersionRepository, snapshotRepository,
             matchResultRepository, processingJobService, stateMachine, jdbcClient,
             resourceOwnershipService, Clock.systemUTC());
    }

    public ApplicationService(
            ApplicationRepository applicationRepository,
            ApplicationStatusHistoryRepository historyRepository,
            CvVersionRepository cvVersionRepository,
            ApplicationCvSnapshotRepository snapshotRepository,
            MatchResultRepository matchResultRepository,
            ProcessingJobService processingJobService,
            ApplicationStateMachine stateMachine,
            JdbcClient jdbcClient,
            ResourceOwnershipService resourceOwnershipService,
            Clock clock) {
        this.applicationRepository = applicationRepository;
        this.historyRepository = historyRepository;
        this.cvVersionRepository = cvVersionRepository;
        this.snapshotRepository = snapshotRepository;
        this.matchResultRepository = matchResultRepository;
        this.processingJobService = processingJobService;
        this.stateMachine = stateMachine;
        this.jdbcClient = jdbcClient;
        this.resourceOwnershipService = resourceOwnershipService;
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    public ApplicationService(
            ApplicationRepository applicationRepository,
            ApplicationStatusHistoryRepository historyRepository,
            CvVersionRepository cvVersionRepository,
            ApplicationCvSnapshotRepository snapshotRepository,
            MatchResultRepository matchResultRepository,
            ProcessingJobService processingJobService,
            ApplicationStateMachine stateMachine,
            JdbcClient jdbcClient) {
        this(applicationRepository, historyRepository, cvVersionRepository, snapshotRepository,
             matchResultRepository, processingJobService, stateMachine, jdbcClient, null, Clock.systemUTC());
    }

    // =========================================================================
    // 1. Submit Application (Candidate applies for a job)
    // =========================================================================

    /**
     * Process a job application submission from a candidate.
     *
     * @param candidateId  the candidate's profile ID
     * @param userId       the authenticated user ID (for history tracking)
     * @param request      the application request containing jobId, cvVersionId, coverLetter
     * @return ApplicationResponse with the created application details
     */
    @Transactional
    public ApplicationResponse applyForJob(UUID candidateId, UUID userId, ApplicationApplyRequest request) {
        UUID jobId = request.getJobId();
        UUID cvVersionId = request.getCvVersionId();

        // 1. Validate job exists, is active, and deadline has not passed
        validateJobIsOpen(jobId);

        // 2. Anti-duplicate: check if candidate already applied to this job
        if (applicationRepository.existsByCandidateIdAndJobId(candidateId, jobId)) {
            throw new DuplicateApplicationException(
                    "You have already applied for this job. Duplicate application is not allowed.");
        }

        // 3. Validate CV version exists and belongs to this candidate
        CvVersion cvVersion = cvVersionRepository.findById(cvVersionId)
                .orElseThrow(() -> new IllegalArgumentException("CV version not found: " + cvVersionId));
        if (!cvVersion.getCandidateId().equals(candidateId)) {
            throw new AccessDeniedException("CV version does not belong to this candidate.");
        }

        // 4. Create the application record
        Instant now = Instant.now(clock);
        ApplicationEntity application = ApplicationEntity.builder()
                .candidateId(candidateId)
                .jobId(jobId)
                .coverLetter(request.getCoverLetter())
                .cvSnapshotUrl(cvVersion.getFilePath())
                .stage(ApplicationStage.NEW.getDbValue())
                .appliedAt(now)
                .updatedAt(now)
                .build();

        ApplicationEntity savedApp;
        try {
            savedApp = applicationRepository.saveAndFlush(application);
        } catch (org.springframework.dao.DataIntegrityViolationException ex) {
            log.warn("Database unique constraint triggered for candidate={} and job={}", candidateId, jobId);
            throw new DuplicateApplicationException(
                    "You have already applied for this job. Duplicate application is not allowed.");
        }
        log.info("Application created: {} (candidate={}, job={})", savedApp.getId(), candidateId, jobId);

        // 5. Create immutable CV snapshot linking application to the CV version
        ApplicationCvSnapshot snapshot = ApplicationCvSnapshot.builder()
                .applicationId(savedApp.getId())
                .cvVersion(cvVersion)
                .createdAt(now)
                .build();
        snapshotRepository.save(snapshot);

        // 6. Record initial status history entry
        ApplicationStatusHistory history = ApplicationStatusHistory.builder()
                .applicationId(savedApp.getId())
                .fromStage(null)
                .toStage(ApplicationStage.NEW.getDbValue())
                .changedBy(userId)
                .reason("Application submitted")
                .createdAt(now)
                .build();
        historyRepository.save(history);

        // 7. Queue AI matching processing job with idempotency
        String idempotencyKey = "app_match_" + savedApp.getId();
        ProcessingJob processingJob = processingJobService.createJob(
                "APPLICATION_MATCHING", "application", savedApp.getId(), idempotencyKey);

        return ApplicationResponse.builder()
                .applicationId(savedApp.getId())
                .candidateId(candidateId)
                .jobId(jobId)
                .stage(savedApp.getStage())
                .appliedAt(savedApp.getAppliedAt())
                .processingJobId(processingJob.getId())
                .message("Application submitted successfully. AI matching has been queued.")
                .build();
    }

    // =========================================================================
    // 2. Update Application Stage (HR transitions the pipeline stage)
    // =========================================================================

    /**
     * Update the stage of an application, validating state machine rules.
     *
     * @param applicationId the application to update
     * @param userId        the HR user performing the transition
     * @param request       the stage update request
     * @return StageUpdateResponse with previous and current stage
     */
    @Transactional
    public StageUpdateResponse updateStage(UUID applicationId, UUID userId, ApplicationStageUpdateRequest request) {
        if (resourceOwnershipService != null && userId != null) {
            resourceOwnershipService.checkEmployerApplicationOwnership(userId, applicationId);
        }

        ApplicationEntity application = applicationRepository.findByIdForUpdate(applicationId)
                .orElseThrow(() -> new IllegalArgumentException("Application not found: " + applicationId));

        ApplicationStage currentStage = application.getStageEnum();
        ApplicationStage targetStage = ApplicationStage.fromDbValue(request.getToStage());

        // Validate the transition via state machine
        stateMachine.validateTransition(currentStage, targetStage);

        Instant now = Instant.now();
        String previousStageValue = application.getStage();

        // Update the application
        application.setStageEnum(targetStage);
        application.setUpdatedAt(now);

        // If rejecting, store the reason
        if (targetStage == ApplicationStage.REJECTED && request.getReason() != null) {
            application.setRejectReason(request.getReason());
        }

        applicationRepository.save(application);

        // Record history entry
        ApplicationStatusHistory history = ApplicationStatusHistory.builder()
                .applicationId(applicationId)
                .fromStage(previousStageValue)
                .toStage(targetStage.getDbValue())
                .changedBy(userId)
                .reason(request.getReason())
                .createdAt(now)
                .build();
        historyRepository.save(history);

        log.info("Application {} stage updated: {} -> {} (by user {})",
                applicationId, previousStageValue, targetStage.getDbValue(), userId);

        return StageUpdateResponse.builder()
                .applicationId(applicationId)
                .previousStage(previousStageValue)
                .currentStage(targetStage.getDbValue())
                .updatedAt(now)
                .build();
    }

    // =========================================================================
    // 3. Get Application Status History
    // =========================================================================

    /**
     * Retrieve the full status transition history for an application.
     */
    public List<ApplicationHistoryResponse> getApplicationHistory(UUID applicationId, UUID userId) {
        if (resourceOwnershipService != null && userId != null) {
            resourceOwnershipService.checkApplicationAccess(userId, applicationId);
        }

        // Verify application exists
        if (!applicationRepository.existsById(applicationId)) {
            throw new IllegalArgumentException("Application not found: " + applicationId);
        }

        return historyRepository.findByApplicationIdOrderByCreatedAtDesc(applicationId)
                .stream()
                .map(h -> ApplicationHistoryResponse.builder()
                        .id(h.getId())
                        .fromStage(h.getFromStage())
                        .toStage(h.getToStage())
                        .changedBy(h.getChangedBy())
                        .reason(h.getReason())
                        .createdAt(h.getCreatedAt())
                        .build())
                .toList();
    }

    public List<ApplicationHistoryResponse> getApplicationHistory(UUID applicationId) {
        return getApplicationHistory(applicationId, null);
    }

    // =========================================================================
    // 4. Get Job Application Rankings (sorted by match score)
    // =========================================================================

    /**
     * Get all applications for a job, ranked by match_results.overall_score DESC.
     * Joins applications with match_results and candidate_profiles/users for name.
     */
    public ApplicationRankingResponse getJobRankings(UUID jobId, UUID userId, String stageFilter, Integer minScore) {
        return getJobRankings(jobId, userId, stageFilter, minScore, null, null);
    }

    public ApplicationRankingResponse getJobRankings(
            UUID jobId, UUID userId, String stageFilter, Integer minScore, Integer page, Integer size) {
        if (resourceOwnershipService != null && userId != null) {
            resourceOwnershipService.checkEmployerJobOwnership(userId, jobId);
        }

        StringBuilder sql = new StringBuilder("""
                SELECT 
                    a.id AS application_id,
                    a.candidate_id,
                    a.stage,
                    a.applied_at,
                    u.full_name AS candidate_name,
                    mr.overall_score,
                    mr.skills_score,
                    mr.experience_score,
                    mr.rationale,
                    mr.breakdown
                FROM applications a
                JOIN candidate_profiles cp ON a.candidate_id = cp.id
                JOIN users u ON cp.user_id = u.id
                LEFT JOIN match_results mr ON mr.application_id = a.id
                WHERE a.job_id = ?
                """);

        List<Object> params = new ArrayList<>();
        params.add(jobId);

        if (stageFilter != null && !stageFilter.isBlank() && !stageFilter.equalsIgnoreCase("all")) {
            sql.append(" AND LOWER(a.stage) = ?");
            params.add(stageFilter.trim().toLowerCase());
        }

        sql.append(" ORDER BY mr.overall_score DESC NULLS LAST, a.applied_at ASC, a.id ASC");

        var query = jdbcClient.sql(sql.toString());
        for (Object param : params) {
            query.param(param);
        }

        List<ApplicationRankingItem> rawItems = query.query((rs, rowNum) -> {
            Integer overallScore = rs.getObject("overall_score") != null ? rs.getInt("overall_score") : null;
            Integer skillsScore = rs.getObject("skills_score") != null ? rs.getInt("skills_score") : null;
            Integer expScore = rs.getObject("experience_score") != null ? rs.getInt("experience_score") : null;
            java.sql.Timestamp appliedTs = rs.getTimestamp("applied_at");
            Map<String, Object> breakdownMap = parseRankingBreakdown(rs);
            String scoringMode = stringOrNull(breakdownMap.get("scoring_mode"));
            String scoringSource = stringOrNull(breakdownMap.get("scoring_source"));
            String provider = stringOrNull(breakdownMap.get("provider"));
            String semanticSource = stringOrNull(breakdownMap.get("semantic_source"));
            Boolean fallbackUsed = breakdownMap.get("fallback_used") instanceof Boolean b ? b : null;
            String algorithmVersion = stringOrNull(breakdownMap.get("algorithm_version"));

            ApplicationRankingItem item = ApplicationRankingItem.builder()
                    .applicationId(rs.getObject("application_id", UUID.class))
                    .candidateId(rs.getObject("candidate_id", UUID.class))
                    .candidateName(rs.getString("candidate_name"))
                    .stage(rs.getString("stage"))
                    .overallScore(overallScore)
                    .skillsScore(skillsScore)
                    .experienceScore(expScore)
                    .rationale(rs.getString("rationale"))
                    .appliedAt(appliedTs != null ? appliedTs.toInstant() : null)
                    .scoringMode(scoringMode)
                    .scoringSource(scoringSource)
                    .provider(provider)
                    .fallbackUsed(fallbackUsed)
                    .algorithmVersion(algorithmVersion)
                    .semanticSource(semanticSource)
                    .embeddingSource(stringOrNull(breakdownMap.get("embedding_source")))
                    .embeddingModel(stringOrNull(breakdownMap.get("embedding_model")))
                    .embeddingProvider(stringOrNull(breakdownMap.get("embedding_provider")))
                    .embeddingFallbackUsed(breakdownMap.get("embedding_fallback_used") instanceof Boolean b ? b : null)
                    .embeddingCompatible(breakdownMap.get("embedding_compatible") instanceof Boolean b ? b : null)
                    .cvEmbedding(embeddingMetadata(breakdownMap.get("cv_embedding")))
                    .jobEmbedding(embeddingMetadata(breakdownMap.get("job_embedding")))
                    .build();
            RankingPolicyComparator.enrich(item, breakdownMap);
            return item;
        }).list();

        List<ApplicationRankingItem> sorted = new ArrayList<>(rawItems);
        sorted.sort(RankingPolicyComparator.COMPARATOR);
        if (minScore != null) {
            sorted.removeIf(item -> item.getRankingScore() == null || item.getRankingScore() < minScore);
        }
        for (int i = 0; i < sorted.size(); i++) {
            sorted.get(i).setRanking(i + 1);
        }

        int totalCandidates = sorted.size();
        List<ApplicationRankingItem> pageItems = sorted;
        Integer validatedPage = null;
        Integer validatedSize = null;
        Integer totalPages = null;
        Boolean last = null;

        if (page != null || size != null) {
            validatedPage = Math.max(page != null ? page : 0, 0);
            validatedSize = (size == null || size <= 0 || size > 100) ? 10 : size;
            totalPages = totalCandidates == 0 ? 0 : (int) Math.ceil((double) totalCandidates / validatedSize);
            int fromIndex = validatedPage * validatedSize;
            int toIndex = Math.min(fromIndex + validatedSize, totalCandidates);
            pageItems = fromIndex >= totalCandidates ? List.of() : sorted.subList(fromIndex, toIndex);
            last = totalPages == 0 || validatedPage >= totalPages - 1;
        }

        return ApplicationRankingResponse.builder()
                .jobId(jobId)
                .totalCandidates(totalCandidates)
                .rankingPolicyVersion(RankingPolicyComparator.POLICY_VERSION)
                .page(validatedPage)
                .size(validatedSize)
                .totalPages(totalPages)
                .last(last)
                .items(pageItems)
                .build();
    }

    public ApplicationRankingResponse getJobRankings(UUID jobId, String stageFilter, Integer minScore) {
        return getJobRankings(jobId, null, stageFilter, minScore);
    }

    private Map<String, Object> parseRankingBreakdown(java.sql.ResultSet rs) {
        try {
            String raw = rs.getString("breakdown");
            if (raw == null || raw.isBlank()) {
                return Map.of();
            }
            Map<String, Object> parsed = BREAKDOWN_MAPPER.readValue(raw, BREAKDOWN_MAP_TYPE);
            return parsed != null ? parsed : Map.of();
        } catch (Exception ignored) {
            return Map.of();
        }
    }

    private Map<String, Object> embeddingMetadata(Object value) {
        if (!(value instanceof Map<?, ?> map)) return null;
        Map<String, Object> metadata = new java.util.LinkedHashMap<>();
        map.forEach((key, entry) -> {
            if (key instanceof String text) metadata.put(text, entry);
        });
        return metadata;
    }

    private String stringOrNull(Object value) {
        if (value == null) return null;
        String text = value.toString().trim();
        return text.isEmpty() ? null : text;
    }

    // =========================================================================
    // 5. Get Employer Applications (Full pipeline list with candidate & job data)
    // =========================================================================

    public List<EmployerApplicationItemResponse> getEmployerApplications(
            UUID userId, UUID companyId, UUID jobId, String stageFilter, String search) {

        List<UUID> targetCompanyIds = new ArrayList<>();
        if (companyId != null) {
            if (resourceOwnershipService != null && userId != null) {
                resourceOwnershipService.checkEmployerCompanyOwnership(userId, companyId);
            }
            targetCompanyIds.add(companyId);
        } else if (jobId != null) {
            if (resourceOwnershipService != null && userId != null) {
                resourceOwnershipService.checkEmployerJobOwnership(userId, jobId);
            }
        } else if (resourceOwnershipService != null && userId != null) {
            List<UUID> userCompanyIds = resourceOwnershipService.getEmployerCompanyIds(userId);
            if (userCompanyIds.isEmpty()) {
                return Collections.emptyList();
            }
            targetCompanyIds.addAll(userCompanyIds);
        }

        StringBuilder sql = new StringBuilder("""
                SELECT 
                    a.id AS application_id,
                    a.candidate_id,
                    u.full_name AS candidate_name,
                    u.email AS candidate_email,
                    COALESCE(u.phone, '') AS candidate_phone,
                    u.avatar_url AS candidate_avatar,
                    COALESCE(cp.headline, '') AS candidate_headline,
                    a.job_id,
                    j.title AS job_title,
                    j.company_id,
                    c.name AS company_name,
                    a.stage,
                    a.reject_reason,
                    a.cover_letter,
                    COALESCE(a.cv_snapshot_url, cp.cv_url) AS cv_snapshot_url,
                    COALESCE(mr.overall_score, a.match_score) AS match_score,
                    mr.skills_score,
                    mr.experience_score,
                    mr.rationale AS match_rationale,
                    a.applied_at,
                    a.updated_at
                FROM applications a
                JOIN jobs j ON a.job_id = j.id
                JOIN companies c ON j.company_id = c.id
                JOIN candidate_profiles cp ON a.candidate_id = cp.id
                JOIN users u ON cp.user_id = u.id
                LEFT JOIN match_results mr ON mr.application_id = a.id
                WHERE j.deleted_at IS NULL
                """);

        List<Object> params = new ArrayList<>();

        if (!targetCompanyIds.isEmpty()) {
            sql.append(" AND j.company_id IN (");
            for (int i = 0; i < targetCompanyIds.size(); i++) {
                if (i > 0) sql.append(", ");
                sql.append("?");
                params.add(targetCompanyIds.get(i));
            }
            sql.append(")");
        }

        if (jobId != null) {
            sql.append(" AND a.job_id = ?");
            params.add(jobId);
        }

        if (stageFilter != null && !stageFilter.isBlank() && !stageFilter.equalsIgnoreCase("all")) {
            sql.append(" AND LOWER(a.stage) = ?");
            params.add(stageFilter.trim().toLowerCase());
        }

        if (search != null && !search.isBlank()) {
            String pattern = "%" + search.trim().toLowerCase() + "%";
            sql.append(" AND (LOWER(u.full_name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(j.title) LIKE ?)");
            params.add(pattern);
            params.add(pattern);
            params.add(pattern);
        }

        sql.append(" ORDER BY a.applied_at DESC");

        var query = jdbcClient.sql(sql.toString());
        for (Object param : params) {
            query.param(param);
        }

        List<EmployerApplicationItemResponse> items = query.query((rs, rowNum) -> {
            UUID id = rs.getObject("application_id", UUID.class);
            UUID candId = rs.getObject("candidate_id", UUID.class);
            UUID jId = rs.getObject("job_id", UUID.class);
            UUID compId = rs.getObject("company_id", UUID.class);

            Integer matchScore = rs.getObject("match_score") != null ? rs.getInt("match_score") : null;
            Integer skillsScore = rs.getObject("skills_score") != null ? rs.getInt("skills_score") : null;
            Integer expScore = rs.getObject("experience_score") != null ? rs.getInt("experience_score") : null;

            java.sql.Timestamp appliedTs = rs.getTimestamp("applied_at");
            java.sql.Timestamp updatedTs = rs.getTimestamp("updated_at");

            return EmployerApplicationItemResponse.builder()
                    .id(id)
                    .applicationId(id)
                    .candidateId(candId)
                    .candidateName(rs.getString("candidate_name"))
                    .candidateEmail(rs.getString("candidate_email"))
                    .candidatePhone(rs.getString("candidate_phone"))
                    .candidateAvatar(rs.getString("candidate_avatar"))
                    .candidateHeadline(rs.getString("candidate_headline"))
                    .jobId(jId)
                    .jobTitle(rs.getString("job_title"))
                    .companyId(compId)
                    .companyName(rs.getString("company_name"))
                    .stage(rs.getString("stage"))
                    .rejectReason(rs.getString("reject_reason"))
                    .coverLetter(rs.getString("cover_letter"))
                    .cvSnapshotUrl(rs.getString("cv_snapshot_url"))
                    .matchScore(matchScore)
                    .skillsScore(skillsScore)
                    .experienceScore(expScore)
                    .matchRationale(rs.getString("match_rationale"))
                    .appliedAt(appliedTs != null ? appliedTs.toInstant() : null)
                    .updatedAt(updatedTs != null ? updatedTs.toInstant() : null)
                    .build();
        }).list();

        attachCandidateSkills(items);
        return items;
    }

    public EmployerApplicationItemResponse getEmployerApplicationDetail(UUID applicationId, UUID userId) {
        if (resourceOwnershipService != null && userId != null) {
            resourceOwnershipService.checkApplicationAccess(userId, applicationId);
        }

        String sql = """
                SELECT 
                    a.id AS application_id,
                    a.candidate_id,
                    u.full_name AS candidate_name,
                    u.email AS candidate_email,
                    COALESCE(u.phone, '') AS candidate_phone,
                    u.avatar_url AS candidate_avatar,
                    COALESCE(cp.headline, '') AS candidate_headline,
                    a.job_id,
                    j.title AS job_title,
                    j.company_id,
                    c.name AS company_name,
                    a.stage,
                    a.reject_reason,
                    a.cover_letter,
                    COALESCE(a.cv_snapshot_url, cp.cv_url) AS cv_snapshot_url,
                    COALESCE(mr.overall_score, a.match_score) AS match_score,
                    mr.skills_score,
                    mr.experience_score,
                    mr.rationale AS match_rationale,
                    a.applied_at,
                    a.updated_at
                FROM applications a
                JOIN jobs j ON a.job_id = j.id
                JOIN companies c ON j.company_id = c.id
                JOIN candidate_profiles cp ON a.candidate_id = cp.id
                JOIN users u ON cp.user_id = u.id
                LEFT JOIN match_results mr ON mr.application_id = a.id
                WHERE a.id = ?
                """;

        EmployerApplicationItemResponse item = jdbcClient.sql(sql)
                .param(applicationId)
                .query((rs, rowNum) -> {
                    UUID id = rs.getObject("application_id", UUID.class);
                    UUID candId = rs.getObject("candidate_id", UUID.class);
                    UUID jId = rs.getObject("job_id", UUID.class);
                    UUID compId = rs.getObject("company_id", UUID.class);

                    Integer matchScore = rs.getObject("match_score") != null ? rs.getInt("match_score") : null;
                    Integer skillsScore = rs.getObject("skills_score") != null ? rs.getInt("skills_score") : null;
                    Integer expScore = rs.getObject("experience_score") != null ? rs.getInt("experience_score") : null;

                    java.sql.Timestamp appliedTs = rs.getTimestamp("applied_at");
                    java.sql.Timestamp updatedTs = rs.getTimestamp("updated_at");

                    return EmployerApplicationItemResponse.builder()
                            .id(id)
                            .applicationId(id)
                            .candidateId(candId)
                            .candidateName(rs.getString("candidate_name"))
                            .candidateEmail(rs.getString("candidate_email"))
                            .candidatePhone(rs.getString("candidate_phone"))
                            .candidateAvatar(rs.getString("candidate_avatar"))
                            .candidateHeadline(rs.getString("candidate_headline"))
                            .jobId(jId)
                            .jobTitle(rs.getString("job_title"))
                            .companyId(compId)
                            .companyName(rs.getString("company_name"))
                            .stage(rs.getString("stage"))
                            .rejectReason(rs.getString("reject_reason"))
                            .coverLetter(rs.getString("cover_letter"))
                            .cvSnapshotUrl(rs.getString("cv_snapshot_url"))
                            .matchScore(matchScore)
                            .skillsScore(skillsScore)
                            .experienceScore(expScore)
                            .matchRationale(rs.getString("match_rationale"))
                            .appliedAt(appliedTs != null ? appliedTs.toInstant() : null)
                            .updatedAt(updatedTs != null ? updatedTs.toInstant() : null)
                            .build();
                })
                .optional()
                .orElseThrow(() -> new IllegalArgumentException("Application not found: " + applicationId));

        attachCandidateSkills(List.of(item));
        return item;
    }

    public EmployerApplicationItemResponse getEmployerApplicationDetail(UUID applicationId) {
        return getEmployerApplicationDetail(applicationId, null);
    }

    private void attachCandidateSkills(List<EmployerApplicationItemResponse> items) {
        if (items.isEmpty()) return;
        List<UUID> candidateIds = items.stream()
                .map(EmployerApplicationItemResponse::getCandidateId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();

        if (candidateIds.isEmpty()) return;

        StringBuilder sql = new StringBuilder("SELECT candidate_id, skill FROM candidate_skills WHERE candidate_id IN (");
        for (int i = 0; i < candidateIds.size(); i++) {
            if (i > 0) sql.append(", ");
            sql.append("?");
        }
        sql.append(")");

        var q = jdbcClient.sql(sql.toString());
        for (UUID cid : candidateIds) {
            q.param(cid);
        }

        Map<UUID, List<String>> skillsMap = new HashMap<>();
        q.query((rs, rowNum) -> {
            UUID cid = rs.getObject("candidate_id", UUID.class);
            String skill = rs.getString("skill");
            skillsMap.computeIfAbsent(cid, k -> new ArrayList<>()).add(skill);
            return null;
        });

        for (EmployerApplicationItemResponse it : items) {
            it.setCandidateSkills(skillsMap.getOrDefault(it.getCandidateId(), List.of()));
        }
    }

    // =========================================================================
    // 6. List & Detail Applications (Candidate & Job view)
    // =========================================================================

    /**
     * Retrieves paginated applications submitted by the given candidate.
     * Enforces that the authenticated user owns this candidate profile.
     *
     * @param candidateId candidate profile ID
     * @param userId      authenticated user ID
     * @param page        0-based page number
     * @param size        number of items per page
     * @param stageFilter optional stage filter
     * @return ApplicationListResponse
     */
    public ApplicationListResponse getMyApplications(UUID candidateId, UUID userId, int page, int size, String stageFilter) {
        if (resourceOwnershipService != null && userId != null) {
            resourceOwnershipService.checkCandidateProfileOwnership(userId, candidateId);
        }

        int validatedPage = Math.max(page, 0);
        int validatedSize = (size <= 0 || size > 100) ? 10 : size;
        Pageable pageable = PageRequest.of(validatedPage, validatedSize, Sort.by(Sort.Direction.DESC, "appliedAt"));

        Page<ApplicationEntity> appPage;
        if (stageFilter != null && !stageFilter.isBlank()) {
            appPage = applicationRepository.findByCandidateIdAndStage(candidateId, stageFilter.trim().toLowerCase(), pageable);
        } else {
            appPage = applicationRepository.findByCandidateId(candidateId, pageable);
        }

        List<ApplicationDetailResponse> items = toDetailResponses(appPage.getContent());

        return ApplicationListResponse.builder()
                .items(items)
                .totalItems(appPage.getTotalElements())
                .page(appPage.getNumber())
                .size(appPage.getSize())
                .totalPages(appPage.getTotalPages())
                .build();
    }

    public ApplicationListResponse getMyApplications(UUID candidateId, int page, int size, String stageFilter) {
        return getMyApplications(candidateId, null, page, size, stageFilter);
    }

    /**
     * Retrieves full application details by application ID.
     * Enforces access control: accessible by the candidate owner OR the managing employer.
     *
     * @param applicationId application ID
     * @param userId        authenticated user ID
     * @return ApplicationDetailResponse
     */
    public ApplicationDetailResponse getApplicationDetail(UUID applicationId, UUID userId) {
        if (resourceOwnershipService != null && userId != null) {
            resourceOwnershipService.checkApplicationAccess(userId, applicationId);
        }

        ApplicationEntity application = applicationRepository.findById(applicationId)
                .orElseThrow(() -> new IllegalArgumentException("Application not found: " + applicationId));

        return toDetailResponse(application);
    }

    public ApplicationDetailResponse getApplicationDetail(UUID applicationId) {
        return getApplicationDetail(applicationId, null);
    }

    /**
     * Retrieves paginated applications for a specific job for HR/Employers.
     * Enforces employer job ownership.
     *
     * @param jobId       job ID
     * @param userId      authenticated HR/employer user ID
     * @param page        0-based page number
     * @param size        number of items per page
     * @param stageFilter optional stage filter
     * @return ApplicationListResponse
     */
    public ApplicationListResponse getJobApplications(UUID jobId, UUID userId, int page, int size, String stageFilter) {
        if (resourceOwnershipService != null && userId != null) {
            resourceOwnershipService.checkEmployerJobOwnership(userId, jobId);
        }

        int validatedPage = Math.max(page, 0);
        int validatedSize = (size <= 0 || size > 100) ? 10 : size;
        Pageable pageable = PageRequest.of(validatedPage, validatedSize, Sort.by(Sort.Direction.DESC, "appliedAt"));

        Page<ApplicationEntity> appPage;
        if (stageFilter != null && !stageFilter.isBlank()) {
            appPage = applicationRepository.findByJobIdAndStage(jobId, stageFilter.trim().toLowerCase(), pageable);
        } else {
            appPage = applicationRepository.findByJobId(jobId, pageable);
        }

        List<ApplicationDetailResponse> items = toDetailResponses(appPage.getContent());

        return ApplicationListResponse.builder()
                .items(items)
                .totalItems(appPage.getTotalElements())
                .page(appPage.getNumber())
                .size(appPage.getSize())
                .totalPages(appPage.getTotalPages())
                .build();
    }

    public ApplicationListResponse getJobApplications(UUID jobId, int page, int size, String stageFilter) {
        return getJobApplications(jobId, null, page, size, stageFilter);
    }

    // =========================================================================
    // Internal helpers
    // =========================================================================

    /**
     * Validates that the job exists, has status 'active', and deadline has not passed
     * according to Vietnam DATE policy (Asia/Ho_Chi_Minh).
     */
    private void validateJobIsOpen(UUID jobId) {
        Optional<Map<String, Object>> jobOpt = jdbcClient.sql("""
                SELECT status, deadline FROM jobs WHERE id = ? AND deleted_at IS NULL
                """)
                .param(jobId)
                .query((rs, rowNum) -> {
                    Map<String, Object> row = new HashMap<>();
                    row.put("status", rs.getString("status"));
                    java.sql.Date deadlineDate = rs.getDate("deadline");
                    if (deadlineDate != null) {
                        row.put("deadline", deadlineDate.toLocalDate());
                    } else {
                        row.put("deadline", rs.getObject("deadline"));
                    }
                    return row;
                })
                .optional();

        if (jobOpt.isEmpty()) {
            throw new IllegalArgumentException("Job not found: " + jobId);
        }

        Map<String, Object> job = jobOpt.get();
        String status = (String) job.get("status");
        if (status == null || !"active".equalsIgnoreCase(status)) {
            throw new IllegalStateException("Job is not accepting applications (status: " + status + ").");
        }

        LocalDate deadline = extractLocalDate(job.get("deadline"));
        if (VietnamDatePolicy.isExpired(deadline, clock)) {
            throw new IllegalStateException("Job application deadline has passed.");
        }
    }

    private LocalDate extractLocalDate(Object rawDeadline) {
        if (rawDeadline == null) {
            return null;
        }
        if (rawDeadline instanceof LocalDate localDate) {
            return localDate;
        }
        if (rawDeadline instanceof java.sql.Date sqlDate) {
            return sqlDate.toLocalDate();
        }
        if (rawDeadline instanceof java.sql.Timestamp timestamp) {
            return timestamp.toInstant().atZone(VietnamDatePolicy.VN_ZONE).toLocalDate();
        }
        if (rawDeadline instanceof Instant instant) {
            return instant.atZone(VietnamDatePolicy.VN_ZONE).toLocalDate();
        }
        return LocalDate.parse(rawDeadline.toString());
    }

    /**
     * Looks up the candidate's full name from users via candidate_profiles.
     */
    private String lookupCandidateName(UUID candidateId) {
        try {
            return jdbcClient.sql("""
                    SELECT u.full_name FROM users u
                    JOIN candidate_profiles cp ON cp.user_id = u.id
                    WHERE cp.id = ?
                    """)
                    .param(candidateId)
                    .query(String.class)
                    .optional()
                    .orElse("Unknown");
        } catch (Exception e) {
            return "Unknown";
        }
    }

    private record JobInfo(String title, String companyName) {}

    /**
     * Looks up job title and company name for an application.
     */
    private JobInfo lookupJobInfo(UUID jobId) {
        try {
            return jdbcClient.sql("""
                    SELECT j.title, c.name AS company_name
                    FROM jobs j
                    JOIN companies c ON c.id = j.company_id
                    WHERE j.id = ?
                    """)
                    .param(jobId)
                    .query((rs, rowNum) -> new JobInfo(
                            rs.getString("title"),
                            rs.getString("company_name")
                    ))
                    .optional()
                    .orElse(new JobInfo("Unknown Job", "Unknown Company"));
        } catch (Exception e) {
            return new JobInfo("Unknown Job", "Unknown Company");
        }
    }

    /**
     * Batch-enriches a list of ApplicationEntity items using at most 2 IN-clause queries
     * (candidate names + job/company info) instead of 2N per-item queries.
     */
    private List<ApplicationDetailResponse> toDetailResponses(List<ApplicationEntity> apps) {
        if (apps == null || apps.isEmpty()) {
            return List.of();
        }
        long startNs = System.nanoTime();
        Set<UUID> candidateIds = new LinkedHashSet<>();
        Set<UUID> jobIds = new LinkedHashSet<>();
        for (ApplicationEntity app : apps) {
            if (app.getCandidateId() != null) candidateIds.add(app.getCandidateId());
            if (app.getJobId() != null) jobIds.add(app.getJobId());
        }

        int queryCount = 0;
        Map<UUID, String> candidateNames = candidateIds.isEmpty() ? Map.of() : lookupCandidateNames(candidateIds);
        if (!candidateIds.isEmpty()) queryCount++;

        Map<UUID, JobInfo> jobInfos = jobIds.isEmpty() ? Map.of() : lookupJobInfos(jobIds);
        if (!jobIds.isEmpty()) queryCount++;

        List<ApplicationDetailResponse> responses = new ArrayList<>(apps.size());
        for (ApplicationEntity app : apps) {
            String candidateName = candidateNames.getOrDefault(app.getCandidateId(), "Unknown");
            JobInfo jobInfo = jobInfos.getOrDefault(app.getJobId(), new JobInfo("Unknown Job", "Unknown Company"));
            responses.add(buildDetailResponse(app, candidateName, jobInfo));
        }

        if (pipelineMetrics != null) {
            long durationMs = (System.nanoTime() - startNs) / 1_000_000L;
            pipelineMetrics.recordEnrichment(durationMs, apps.size(), queryCount);
        }
        return responses;
    }

    private Map<UUID, String> lookupCandidateNames(Set<UUID> candidateIds) {
        try {
            String placeholders = String.join(", ", Collections.nCopies(candidateIds.size(), "?"));
            String sql = "SELECT cp.id, u.full_name FROM users u JOIN candidate_profiles cp ON cp.user_id = u.id WHERE cp.id IN ("
                    + placeholders + ")";
            var query = jdbcClient.sql(sql);
            for (UUID id : candidateIds) {
                query.param(id);
            }
            Map<UUID, String> result = new HashMap<>();
            query.query((rs, rowNum) -> {
                UUID id = rs.getObject("id", UUID.class);
                String name = rs.getString("full_name");
                if (id != null && name != null) {
                    result.put(id, name);
                }
                return null;
            }).list();
            return result;
        } catch (Exception e) {
            return Map.of();
        }
    }

    private Map<UUID, JobInfo> lookupJobInfos(Set<UUID> jobIds) {
        try {
            String placeholders = String.join(", ", Collections.nCopies(jobIds.size(), "?"));
            String sql = "SELECT j.id, j.title, c.name AS company_name FROM jobs j JOIN companies c ON c.id = j.company_id WHERE j.id IN ("
                    + placeholders + ")";
            var query = jdbcClient.sql(sql);
            for (UUID id : jobIds) {
                query.param(id);
            }
            Map<UUID, JobInfo> result = new HashMap<>();
            query.query((rs, rowNum) -> {
                UUID id = rs.getObject("id", UUID.class);
                String title = rs.getString("title");
                String companyName = rs.getString("company_name");
                if (id != null) {
                    result.put(id, new JobInfo(
                            title != null ? title : "Unknown Job",
                            companyName != null ? companyName : "Unknown Company"));
                }
                return null;
            }).list();
            return result;
        } catch (Exception e) {
            return Map.of();
        }
    }

    /**
     * Enriches an ApplicationEntity into an ApplicationDetailResponse DTO.
     */
    private ApplicationDetailResponse toDetailResponse(ApplicationEntity app) {
        String candidateName = lookupCandidateName(app.getCandidateId());
        JobInfo jobInfo = lookupJobInfo(app.getJobId());
        return buildDetailResponse(app, candidateName, jobInfo);
    }

    private ApplicationDetailResponse buildDetailResponse(ApplicationEntity app, String candidateName, JobInfo jobInfo) {
        return ApplicationDetailResponse.builder()
                .applicationId(app.getId())
                .candidateId(app.getCandidateId())
                .candidateName(candidateName)
                .jobId(app.getJobId())
                .jobTitle(jobInfo.title())
                .companyName(jobInfo.companyName())
                .coverLetter(app.getCoverLetter())
                .cvSnapshotUrl(app.getCvSnapshotUrl())
                .stage(app.getStage())
                .rejectReason(app.getRejectReason())
                .matchScore(app.getMatchScore())
                .appliedAt(app.getAppliedAt())
                .updatedAt(app.getUpdatedAt())
                .build();
    }

    // =========================================================================
    // Custom exception for duplicate applications
    // =========================================================================

    /**
     * Thrown when a candidate attempts to apply for a job they've already applied to.
     * Should be mapped to HTTP 409 Conflict by the exception handler.
     */
    public static class DuplicateApplicationException extends RuntimeException {
        public DuplicateApplicationException(String message) {
            super(message);
        }
    }
}
