package com.matchajob.api.recruitment.service;

import com.matchajob.api.recruitment.dto.JobSearchCriteria;
import com.matchajob.api.recruitment.dto.PageResponse;
import com.matchajob.api.recruitment.dto.JobSummaryResponse;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.PersistenceContext;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
@Tag("benchmark")
class JobSearchLoadBenchmarkIT {
    private static final UUID SEEDED_COMPANY_ID = UUID.fromString("d0000000-0000-0000-0000-000000000001");
    private static final int PAGE_SIZE = 50;
    private static final int SAMPLES = 30;

    @Autowired
    private JdbcClient jdbcClient;

    @Autowired
    private JobService jobService;

    @Autowired
    private EntityManagerFactory entityManagerFactory;

    @PersistenceContext
    private EntityManager entityManager;

    @Test
    void measuresFilteredSortedPaginationAtOneAndTenThousandJobs() {
        benchmarkDataset("1k", 1_000);
        benchmarkDataset("10k", 10_000);
    }

    private void benchmarkDataset(String label, int size) {
        int inserted = jdbcClient.sql("""
                INSERT INTO jobs (
                    id, company_id, created_by, title, slug, work_type, salary_mode, salary_currency,
                    status, applicant_count, view_count, created_at, updated_at, deadline
                )
                SELECT gen_random_uuid(), company.id, company.owner_id,
                       'Benchmark-' || ? || '-' || lpad(generated.n::TEXT, 5, '0'),
                       'benchmark-' || ? || '-' || generated.n,
                       'full_time', 'negotiable', 'VND', 'active', 0, 0, now(), now(), CURRENT_DATE + 30
                FROM companies company
                CROSS JOIN generate_series(1, ?) AS generated(n)
                WHERE company.id = ? AND company.deleted_at IS NULL
                """)
                .params(label, label, size, SEEDED_COMPANY_ID)
                .update();
        assertThat(inserted).isEqualTo(size);

        jdbcClient.sql("""
                INSERT INTO job_skills (job_id, skill_id)
                SELECT job.id, skill.id
                FROM jobs job
                CROSS JOIN LATERAL (
                    SELECT id FROM skills ORDER BY name LIMIT 3
                ) skill
                WHERE job.company_id = ?
                  AND job.title LIKE ?
                ON CONFLICT DO NOTHING
                """)
                .params(SEEDED_COMPANY_ID, "Benchmark-" + label + "-%")
                .update();

        JobSearchCriteria criteria = JobSearchCriteria.builder()
                .keyword("Benchmark-" + label)
                .status("active")
                .sortBy("title_asc")
                .page(0)
                .size(PAGE_SIZE)
                .build();

        PageResponse<JobSummaryResponse> warmup = jobService.searchJobs(criteria);
        assertThat(warmup.getTotalElements()).isEqualTo(size);
        for (int i = 0; i < 5; i++) {
            entityManager.clear();
            jobService.searchJobs(criteria);
        }

        SessionFactory sessionFactory = entityManagerFactory.unwrap(SessionFactory.class);
        Statistics statistics = sessionFactory.getStatistics();
        statistics.setStatisticsEnabled(true);
        entityManager.clear();
        statistics.clear();
        PageResponse<JobSummaryResponse> measured = jobService.searchJobs(criteria);
        long queryCount = statistics.getPrepareStatementCount();
        assertThat(measured.getContent()).hasSize(PAGE_SIZE);
        assertThat(queryCount).as("page, count, company-name and batched skills queries")
                .isLessThanOrEqualTo(6);

        List<Long> elapsedMillis = new ArrayList<>(SAMPLES);
        List<Long> heapDeltas = new ArrayList<>(SAMPLES);
        Runtime runtime = Runtime.getRuntime();
        for (int sample = 0; sample < SAMPLES; sample++) {
            entityManager.clear();
            long heapBefore = runtime.totalMemory() - runtime.freeMemory();
            long start = System.nanoTime();
            PageResponse<JobSummaryResponse> result = jobService.searchJobs(criteria);
            elapsedMillis.add((System.nanoTime() - start) / 1_000_000);
            long heapAfter = runtime.totalMemory() - runtime.freeMemory();
            heapDeltas.add(Math.max(0, heapAfter - heapBefore));
            assertThat(result.getTotalElements()).isEqualTo(size);
        }

        criteria.setPage(1);
        PageResponse<JobSummaryResponse> secondPage = jobService.searchJobs(criteria);
        assertThat(secondPage.getContent())
                .extracting(JobSummaryResponse::getId)
                .doesNotContainAnyElementsOf(measured.getContent().stream().map(JobSummaryResponse::getId).toList());
        criteria.setPage(measured.getTotalPages() - 1);
        assertThat(jobService.searchJobs(criteria).isLast()).isTrue();

        elapsedMillis.sort(Long::compareTo);
        heapDeltas.sort(Long::compareTo);
        System.out.printf(
                "Job search benchmark dataset=%s jobs=%d samples=%d queries-per-page=%d p50=%dms p95=%dms p50-heap-delta=%dB p95-heap-delta=%dB%n",
                label,
                size,
                SAMPLES,
                queryCount,
                percentile(elapsedMillis, 0.50),
                percentile(elapsedMillis, 0.95),
                percentile(heapDeltas, 0.50),
                percentile(heapDeltas, 0.95));
    }

    private static long percentile(List<Long> sortedValues, double percentile) {
        int index = Math.max(0, (int) Math.ceil(percentile * sortedValues.size()) - 1);
        return sortedValues.get(index);
    }
}
