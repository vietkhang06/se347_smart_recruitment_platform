package com.matchajob.api.recruitment.service;

import com.matchajob.api.recruitment.dto.JobStatsSummaryDto;
import com.matchajob.api.recruitment.dto.KeyCountDto;
import com.matchajob.api.recruitment.repository.JobRepository;
import com.matchajob.common.time.VietnamDatePolicy;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class StatsService {

    private final JobRepository jobRepository;

    @Transactional(readOnly = true)
    public Map<String, Long> getJobCountByStatus() {
        return jobRepository.countJobsByStatus().stream()
                .collect(Collectors.toMap(
                        row -> row.getKey().toLowerCase(),
                        KeyCountDto::getCount));
    }

    @Transactional(readOnly = true)
    public JobStatsSummaryDto getComprehensiveJobStats() {
        LocalDate today = VietnamDatePolicy.todayVn();

        // 1. Group by status
        Map<String, Long> statusMap = getJobCountByStatus();
        long totalJobs = statusMap.values().stream().mapToLong(Long::longValue).sum();

        // 2. Active non-expired vs expired
        long activeNonExpired = jobRepository.countActiveNonExpiredJobs(today);
        long activeExpired = jobRepository.countActiveExpiredJobs(today);

        // 3. Category breakdown
        Map<String, Long> categoryMap = toMap(jobRepository.countJobsByCategory(), false);

        // 4. Level breakdown
        Map<String, Long> levelMap = toMap(jobRepository.countJobsByLevel(), true);

        // 5. WorkType breakdown
        Map<String, Long> workTypeMap = toMap(jobRepository.countJobsByWorkType(), true);

        // 6. Metrics (applicant count and view count)
        long totalApplicants = 0;
        long totalViews = 0;
        List<Object[]> metrics = jobRepository.getAggregatedMetrics();
        if (!metrics.isEmpty() && metrics.get(0) != null) {
            Object[] row = metrics.get(0);
            totalApplicants = row[0] != null ? ((Number) row[0]).longValue() : 0L;
            totalViews = row[1] != null ? ((Number) row[1]).longValue() : 0L;
        }

        return JobStatsSummaryDto.builder()
                .totalJobs(totalJobs)
                .activeJobs(activeNonExpired)
                .expiredJobs(activeExpired)
                .draftJobs(statusMap.getOrDefault("draft", 0L))
                .pausedJobs(statusMap.getOrDefault("paused", 0L))
                .closedJobs(statusMap.getOrDefault("closed", 0L))
                .pendingJobs(statusMap.getOrDefault("pending", 0L))
                .totalApplicants(totalApplicants)
                .totalViews(totalViews)
                .statusBreakdown(statusMap)
                .categoryBreakdown(categoryMap)
                .levelBreakdown(levelMap)
                .workTypeBreakdown(workTypeMap)
                .build();
    }

    private static Map<String, Long> toMap(List<KeyCountDto> rows, boolean lowerCaseKeys) {
        return rows.stream().collect(Collectors.toMap(
                row -> lowerCaseKeys ? row.getKey().toLowerCase() : row.getKey(),
                KeyCountDto::getCount));
    }
}
