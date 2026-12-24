package com.matchajob.api.recruitment.service;

import com.matchajob.api.recruitment.dto.JobSearchCriteria;
import com.matchajob.api.recruitment.dto.JobSummaryResponse;
import com.matchajob.api.recruitment.dto.PageResponse;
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
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
@Tag("benchmark")
class JobSearchExplainBenchmarkIT {

    private static final UUID SEEDED_COMPANY_ID = UUID.fromString("d0000000-0000-0000-0000-000000000001");
    private static final int PAGE_SIZE = 20;
    private static final int WARMUP = 5;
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
    void benchmark1kWithExplainAnalyze() {
        runSuite("1k", 1_000);
    }

    @Test
    void benchmark10kWithExplainAnalyze() {
        runSuite("10k", 10_000);
    }

    private void runSuite(String label, int size) {
        long leftoverBenchRows = jdbcClient.sql("SELECT COUNT(*) FROM jobs WHERE slug LIKE 'p817-%'")
                .query(Long.class).single();
        assertThat(leftoverBenchRows)
                .as("Each benchmark dataset must start without leftover rows from previous suites")
                .isZero();

        long baselineActive = jdbcClient.sql("""
                SELECT COUNT(*) FROM jobs
                WHERE deleted_at IS NULL
                  AND LOWER(status) = 'active'
                  AND (deadline IS NULL OR deadline >= CURRENT_DATE)
                """).query(Long.class).single();

        List<UUID> categoryIds = jdbcClient.sql("SELECT id FROM categories WHERE deleted_at IS NULL ORDER BY name")
                .query(UUID.class).list();
        List<UUID> skillIds = jdbcClient.sql("SELECT id FROM skills WHERE deleted_at IS NULL ORDER BY name")
                .query(UUID.class).list();
        assertThat(categoryIds).isNotEmpty();
        assertThat(skillIds).isNotEmpty();

        UUID targetCategory = categoryIds.get(0);
        UUID targetSkill = skillIds.get(0);

        int inserted = jdbcClient.sql("""
                INSERT INTO jobs (
                    id, company_id, category_id, created_by, title, slug, level, work_type, location,
                    salary_mode, salary_min, salary_max, salary_currency, experience,
                    status, applicant_count, view_count, posted_at, created_at, updated_at, deadline
                )
                SELECT gen_random_uuid(),
                       company.id,
                       CASE WHEN generated.n % 2 = 0 THEN ?::uuid ELSE ?::uuid END,
                       company.owner_id,
                       'Bench-' || ? || '-' || CASE WHEN generated.n % 3 = 0 THEN 'Java Engineer ' ELSE 'Product Designer ' END || lpad(generated.n::TEXT, 5, '0'),
                       'p817-' || ? || '-' || generated.n,
                       CASE generated.n % 4 WHEN 0 THEN 'senior' WHEN 1 THEN 'middle' WHEN 2 THEN 'junior' ELSE 'fresher' END,
                       CASE generated.n % 3 WHEN 0 THEN 'full_time' WHEN 1 THEN 'remote' ELSE 'hybrid' END,
                       CASE generated.n % 3 WHEN 0 THEN 'Ho Chi Minh City' WHEN 1 THEN 'Ha Noi' ELSE 'Da Nang' END,
                       'range',
                       10000000 + (generated.n % 20) * 1000000,
                       20000000 + (generated.n % 20) * 2000000,
                       'VND',
                       '2-4 years',
                       'active',
                       0, 0,
                       now() - (generated.n || ' minutes')::interval,
                       now() - (generated.n || ' minutes')::interval,
                       now(),
                       CURRENT_DATE + 30
                FROM companies company
                CROSS JOIN generate_series(1, ?) AS generated(n)
                WHERE company.id = ? AND company.deleted_at IS NULL
                """)
                .params(targetCategory, categoryIds.get(categoryIds.size() - 1), label, label, size, SEEDED_COMPANY_ID)
                .update();
        assertThat(inserted).isEqualTo(size);

        long totalActiveAfterSeed = jdbcClient.sql("""
                SELECT COUNT(*) FROM jobs
                WHERE deleted_at IS NULL
                  AND LOWER(status) = 'active'
                  AND (deadline IS NULL OR deadline >= CURRENT_DATE)
                """).query(Long.class).single();
        assertThat(totalActiveAfterSeed)
                .as("Active job count must equal baseline (%d) + seeded (%d)", baselineActive, size)
                .isEqualTo(baselineActive + size);

        jdbcClient.sql("""
                INSERT INTO job_skills (job_id, skill_id)
                SELECT job.id, skill.id
                FROM jobs job
                CROSS JOIN LATERAL (
                    SELECT id FROM skills WHERE deleted_at IS NULL ORDER BY name LIMIT 3
                ) skill
                WHERE job.company_id = ?
                  AND job.slug LIKE ?
                ON CONFLICT DO NOTHING
                """)
                .params(SEEDED_COMPANY_ID, "p817-" + label + "-%")
                .update();

        // Update planner statistics on the newly seeded dataset
        jdbcClient.sql("ANALYZE jobs").update();
        jdbcClient.sql("ANALYZE job_skills").update();
        jdbcClient.sql("ANALYZE companies").update();

        System.out.printf("%n================ P8-17 BENCHMARK DATASET=%s (size=%d) ================%n", label, size);

        // Scenario 1: Default active list + postedAt_desc
        measureScenario(label, "default_list", JobSearchCriteria.builder()
                .status("active")
                .sortBy("postedAt_desc")
                .page(0)
                .size(PAGE_SIZE)
                .build());

        // Scenario 2: Keyword search + title_asc
        measureScenario(label, "keyword_search", JobSearchCriteria.builder()
                .keyword("Bench-" + label + "-Java")
                .status("active")
                .sortBy("title_asc")
                .page(0)
                .size(PAGE_SIZE)
                .build());

        // Scenario 3: Combined filter (category + level + workType + location + salary + skillIds) + salary_desc
        measureScenario(label, "combined_filter_skill", JobSearchCriteria.builder()
                .keyword("Bench-" + label)
                .categoryId(targetCategory)
                .level("senior")
                .workType("full_time")
                .location("Ho Chi Minh")
                .salaryMin(15_000_000L)
                .salaryMax(50_000_000L)
                .skillIds(List.of(targetSkill))
                .status("active")
                .sortBy("salary_desc")
                .page(0)
                .size(PAGE_SIZE)
                .build());

        // Scenario 4: Deep pagination (middle page) + verify no overlap between page 0 and page 1
        JobSearchCriteria pageCriteria = JobSearchCriteria.builder()
                .keyword("Bench-" + label)
                .status("active")
                .sortBy("postedAt_desc")
                .page(0)
                .size(PAGE_SIZE)
                .build();
        PageResponse<JobSummaryResponse> p0 = jobService.searchJobs(pageCriteria);
        assertThat(p0.getTotalElements())
                .as("API totalElements for dataset %s must match seeded size", label)
                .isEqualTo(size);
        pageCriteria.setPage(1);
        PageResponse<JobSummaryResponse> p1 = jobService.searchJobs(pageCriteria);
        Set<UUID> ids0 = new LinkedHashSet<>(p0.getContent().stream().map(JobSummaryResponse::getId).toList());
        assertThat(p1.getContent()).extracting(JobSummaryResponse::getId).doesNotContainAnyElementsOf(ids0);

        int midPage = Math.max(1, p0.getTotalPages() / 2);
        measureScenario(label, "deep_pagination_mid", JobSearchCriteria.builder()
                .keyword("Bench-" + label)
                .status("active")
                .sortBy("postedAt_desc")
                .page(midPage)
                .size(PAGE_SIZE)
                .build());

        // EXPLAIN (ANALYZE, BUFFERS) for representative SQL queries
        printExplain(label, "EXPLAIN_DEFAULT_LIST", """
                EXPLAIN (ANALYZE, BUFFERS)
                SELECT j.id, j.title, j.posted_at
                FROM jobs j
                WHERE j.deleted_at IS NULL
                  AND LOWER(j.status) = 'active'
                  AND (j.deadline IS NULL OR j.deadline >= CURRENT_DATE)
                ORDER BY j.posted_at DESC, j.id DESC
                LIMIT 20 OFFSET 0
                """);

        String keywordPattern = "%bench-" + label.toLowerCase() + "-java%";
        printExplain(label, "EXPLAIN_KEYWORD_SEARCH", """
                EXPLAIN (ANALYZE, BUFFERS)
                SELECT j.id, j.title
                FROM jobs j
                WHERE j.deleted_at IS NULL
                  AND LOWER(j.status) = 'active'
                  AND (j.deadline IS NULL OR j.deadline >= CURRENT_DATE)
                  AND (
                      LOWER(j.title) LIKE '%s'
                      OR LOWER(j.location) LIKE '%s'
                      OR EXISTS (
                          SELECT 1 FROM companies c
                          WHERE c.id = j.company_id
                            AND c.deleted_at IS NULL
                            AND LOWER(c.name) LIKE '%s'
                      )
                  )
                ORDER BY j.title ASC, j.id ASC
                LIMIT 20 OFFSET 0
                """.formatted(keywordPattern, keywordPattern, keywordPattern));

        printExplain(label, "EXPLAIN_COMBINED_SKILL_EXISTS", """
                EXPLAIN (ANALYZE, BUFFERS)
                SELECT j.id, j.salary_max
                FROM jobs j
                WHERE j.deleted_at IS NULL
                  AND LOWER(j.status) = 'active'
                  AND (j.deadline IS NULL OR j.deadline >= CURRENT_DATE)
                  AND j.category_id = '%s'::uuid
                  AND LOWER(j.level) = 'senior'
                  AND LOWER(j.work_type) = 'full_time'
                  AND LOWER(j.location) LIKE '%%ho chi minh%%'
                  AND (j.salary_max >= 15000000 OR j.salary_min >= 15000000)
                  AND j.salary_min <= 50000000
                  AND EXISTS (
                      SELECT 1 FROM job_skills js
                      WHERE js.job_id = j.id AND js.skill_id = '%s'::uuid
                  )
                ORDER BY j.salary_max DESC NULLS LAST, j.id DESC
                LIMIT 20 OFFSET 0
                """.formatted(targetCategory, targetSkill));
    }

    private void measureScenario(String dataset, String scenario, JobSearchCriteria criteria) {
        for (int i = 0; i < WARMUP; i++) {
            entityManager.clear();
            jobService.searchJobs(criteria);
        }

        SessionFactory sf = entityManagerFactory.unwrap(SessionFactory.class);
        Statistics stats = sf.getStatistics();
        stats.setStatisticsEnabled(true);
        entityManager.clear();
        stats.clear();

        PageResponse<JobSummaryResponse> first = jobService.searchJobs(criteria);
        long queryCount = stats.getPrepareStatementCount();
        assertThat(queryCount).as("query count must remain constant O(1) per page").isLessThanOrEqualTo(6);

        List<Long> micros = new ArrayList<>(SAMPLES);
        for (int i = 0; i < SAMPLES; i++) {
            entityManager.clear();
            long start = System.nanoTime();
            PageResponse<JobSummaryResponse> res = jobService.searchJobs(criteria);
            micros.add((System.nanoTime() - start) / 1_000);
            assertThat(res.getTotalElements()).isEqualTo(first.getTotalElements());
        }
        micros.sort(Long::compareTo);
        System.out.printf(Locale.ROOT,
                "RESULT dataset=%s scenario=%s total=%d pageSize=%d queries=%d p50=%.2fms p95=%.2fms%n",
                dataset,
                scenario,
                first.getTotalElements(),
                first.getContent().size(),
                queryCount,
                percentile(micros, 0.50) / 1000.0,
                percentile(micros, 0.95) / 1000.0);
    }

    private void printExplain(String dataset, String name, String sql) {
        List<String> lines = jdbcClient.sql(sql).query(String.class).list();
        System.out.printf("--- %s [%s] ---%n", name, dataset);
        for (String line : lines) {
            System.out.println(line);
        }
    }

    private static long percentile(List<Long> sorted, double p) {
        int idx = Math.max(0, (int) Math.ceil(p * sorted.size()) - 1);
        return sorted.get(idx);
    }
}
