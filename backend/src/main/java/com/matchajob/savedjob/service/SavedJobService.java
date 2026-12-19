package com.matchajob.savedjob.service;

import com.matchajob.api.recruitment.dto.PageResponse;
import com.matchajob.api.recruitment.exception.JobNotFoundException;
import com.matchajob.common.time.VietnamDatePolicy;
import com.matchajob.savedjob.dto.SavedJobCountResponse;
import com.matchajob.savedjob.dto.SavedJobIdsResponse;
import com.matchajob.savedjob.dto.SavedJobItemResponse;
import com.matchajob.savedjob.dto.SavedJobStatusResponse;
import com.matchajob.savedjob.model.SavedJob;
import com.matchajob.savedjob.model.SavedJobId;
import com.matchajob.savedjob.repository.SavedJobRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Date;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

@Service
public class SavedJobService {

    private static final String VISIBLE_JOB_CONDITION =
            "j.deleted_at IS NULL AND LOWER(j.status) NOT IN ('draft', 'pending')";

    private final SavedJobRepository savedJobRepository;
    private final JdbcClient jdbcClient;
    private final Clock clock;

    @Autowired
    public SavedJobService(SavedJobRepository savedJobRepository, JdbcClient jdbcClient) {
        this(savedJobRepository, jdbcClient, Clock.systemUTC());
    }

    public SavedJobService(SavedJobRepository savedJobRepository, JdbcClient jdbcClient, Clock clock) {
        this.savedJobRepository = savedJobRepository;
        this.jdbcClient = jdbcClient;
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    @Transactional
    public SavedJobStatusResponse saveJob(UUID userId, UUID jobId) {
        String status = jdbcClient.sql("""
                SELECT status FROM jobs WHERE id = ? AND deleted_at IS NULL
                """)
                .param(jobId)
                .query(String.class)
                .optional()
                .orElseThrow(() -> new JobNotFoundException(jobId));

        String normalizedStatus = status != null ? status.trim().toLowerCase(Locale.ROOT) : "";
        if ("draft".equals(normalizedStatus) || "pending".equals(normalizedStatus)) {
            throw new JobNotFoundException(jobId);
        }

        Optional<SavedJob> existing = savedJobRepository.findByIdUserIdAndIdJobId(userId, jobId);
        if (existing.isPresent()) {
            return SavedJobStatusResponse.builder()
                    .jobId(jobId)
                    .saved(true)
                    .savedAt(existing.get().getSavedAt())
                    .totalSaved(countVisibleSavedJobs(userId))
                    .build();
        }

        if (!"active".equals(normalizedStatus)) {
            throw new IllegalStateException("Job is not active and cannot be saved (status: " + status + ").");
        }

        Instant now = Instant.now(clock);
        SavedJob savedJob = SavedJob.builder()
                .id(new SavedJobId(userId, jobId))
                .savedAt(now)
                .build();

        SavedJob persisted;
        try {
            persisted = savedJobRepository.saveAndFlush(savedJob);
        } catch (DataIntegrityViolationException ex) {
            persisted = savedJobRepository.findByIdUserIdAndIdJobId(userId, jobId)
                    .orElseThrow(() -> ex);
        }

        return SavedJobStatusResponse.builder()
                .jobId(jobId)
                .saved(true)
                .savedAt(persisted.getSavedAt())
                .totalSaved(countVisibleSavedJobs(userId))
                .build();
    }

    @Transactional
    public SavedJobStatusResponse removeSavedJob(UUID userId, UUID jobId) {
        savedJobRepository.deleteByIdUserIdAndIdJobId(userId, jobId);
        return SavedJobStatusResponse.builder()
                .jobId(jobId)
                .saved(false)
                .savedAt(null)
                .totalSaved(countVisibleSavedJobs(userId))
                .build();
    }

    @Transactional(readOnly = true)
    public PageResponse<SavedJobItemResponse> listSavedJobs(
            UUID userId, int page, int size, boolean onlyOpen, String keyword) {

        int validatedPage = Math.max(page, 0);
        int validatedSize = (size <= 0 || size > 100) ? 10 : size;

        StringBuilder whereClause = new StringBuilder(" WHERE sj.user_id = ? AND ")
                .append(VISIBLE_JOB_CONDITION);
        List<Object> params = new ArrayList<>();
        params.add(userId);

        LocalDate todayVn = VietnamDatePolicy.todayVn(clock);
        if (onlyOpen) {
            whereClause.append(" AND LOWER(j.status) = 'active' AND (j.deadline IS NULL OR j.deadline >= ?)");
            params.add(Date.valueOf(todayVn));
        }

        if (keyword != null && !keyword.isBlank()) {
            String pattern = "%" + keyword.trim().toLowerCase(Locale.ROOT) + "%";
            whereClause.append(" AND (LOWER(j.title) LIKE ? OR LOWER(c.name) LIKE ?)");
            params.add(pattern);
            params.add(pattern);
        }

        String countSql = """
                SELECT COUNT(*)
                FROM saved_jobs sj
                JOIN jobs j ON sj.job_id = j.id
                JOIN companies c ON j.company_id = c.id
                """ + whereClause;

        var countQuery = jdbcClient.sql(countSql);
        for (Object param : params) {
            countQuery.param(param);
        }
        Long totalObj = countQuery.query(Long.class).single();
        long totalElements = totalObj != null ? totalObj : 0L;

        String dataSql = """
                SELECT
                    j.id AS job_id,
                    j.company_id,
                    c.name AS company_name,
                    cat.name AS category_name,
                    j.title,
                    j.slug,
                    j.level,
                    j.work_type,
                    j.location,
                    j.salary_mode,
                    j.salary_min,
                    j.salary_max,
                    j.salary_currency,
                    j.status,
                    j.deadline,
                    j.posted_at,
                    sj.saved_at
                FROM saved_jobs sj
                JOIN jobs j ON sj.job_id = j.id
                JOIN companies c ON j.company_id = c.id
                LEFT JOIN categories cat ON j.category_id = cat.id
                """ + whereClause + " ORDER BY sj.saved_at DESC, sj.job_id ASC LIMIT ? OFFSET ?";

        var dataQuery = jdbcClient.sql(dataSql);
        for (Object param : params) {
            dataQuery.param(param);
        }
        dataQuery.param(validatedSize);
        dataQuery.param((long) validatedPage * validatedSize);

        List<SavedJobItemResponse> content = dataQuery.query((rs, rowNum) -> {
            Date deadlineSql = rs.getDate("deadline");
            LocalDate deadline = deadlineSql != null ? deadlineSql.toLocalDate() : null;
            String jobStatus = rs.getString("status");
            boolean accepting = "active".equalsIgnoreCase(jobStatus)
                    && VietnamDatePolicy.isAcceptingDeadline(deadline, clock);
            Timestamp postedTs = rs.getTimestamp("posted_at");
            Timestamp savedTs = rs.getTimestamp("saved_at");
            Number salaryMinNum = (Number) rs.getObject("salary_min");
            Number salaryMaxNum = (Number) rs.getObject("salary_max");

            return SavedJobItemResponse.builder()
                    .jobId(rs.getObject("job_id", UUID.class))
                    .companyId(rs.getObject("company_id", UUID.class))
                    .companyName(rs.getString("company_name"))
                    .categoryName(rs.getString("category_name"))
                    .title(rs.getString("title"))
                    .slug(rs.getString("slug"))
                    .level(rs.getString("level"))
                    .workType(rs.getString("work_type"))
                    .location(rs.getString("location"))
                    .salaryMode(rs.getString("salary_mode"))
                    .salaryMin(salaryMinNum != null ? salaryMinNum.longValue() : null)
                    .salaryMax(salaryMaxNum != null ? salaryMaxNum.longValue() : null)
                    .salaryCurrency(rs.getString("salary_currency"))
                    .status(jobStatus)
                    .deadline(deadline)
                    .postedAt(postedTs != null ? postedTs.toInstant() : null)
                    .savedAt(savedTs != null ? savedTs.toInstant() : null)
                    .acceptingApplications(accepting)
                    .build();
        }).list();

        int totalPages = totalElements == 0 ? 0 : (int) Math.ceil((double) totalElements / validatedSize);
        boolean last = totalPages == 0 || validatedPage >= totalPages - 1;

        return PageResponse.<SavedJobItemResponse>builder()
                .content(content)
                .page(validatedPage)
                .size(validatedSize)
                .totalElements(totalElements)
                .totalPages(totalPages)
                .last(last)
                .build();
    }

    @Transactional(readOnly = true)
    public SavedJobCountResponse countSavedJobs(UUID userId) {
        return SavedJobCountResponse.builder()
                .count(countVisibleSavedJobs(userId))
                .build();
    }

    @Transactional(readOnly = true)
    public SavedJobIdsResponse getSavedJobIds(UUID userId) {
        List<UUID> jobIds = jdbcClient.sql("""
                SELECT sj.job_id
                FROM saved_jobs sj
                JOIN jobs j ON sj.job_id = j.id
                WHERE sj.user_id = ?
                """ + " AND " + VISIBLE_JOB_CONDITION
                + " ORDER BY sj.saved_at DESC, sj.job_id ASC")
                .param(userId)
                .query(UUID.class)
                .list();

        return SavedJobIdsResponse.builder()
                .jobIds(jobIds)
                .count(jobIds.size())
                .build();
    }

    private long countVisibleSavedJobs(UUID userId) {
        Long count = jdbcClient.sql("""
                SELECT COUNT(*)
                FROM saved_jobs sj
                JOIN jobs j ON sj.job_id = j.id
                WHERE sj.user_id = ?
                """ + " AND " + VISIBLE_JOB_CONDITION)
                .param(userId)
                .query(Long.class)
                .single();
        return count != null ? count : 0L;
    }
}
