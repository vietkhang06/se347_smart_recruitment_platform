package com.matchajob.savedjob.service;

import com.matchajob.api.recruitment.dto.PageResponse;
import com.matchajob.api.recruitment.exception.JobNotFoundException;
import com.matchajob.savedjob.dto.SavedJobCountResponse;
import com.matchajob.savedjob.dto.SavedJobIdsResponse;
import com.matchajob.savedjob.dto.SavedJobItemResponse;
import com.matchajob.savedjob.dto.SavedJobStatusResponse;
import com.matchajob.savedjob.model.SavedJob;
import com.matchajob.savedjob.model.SavedJobId;
import com.matchajob.savedjob.repository.SavedJobRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;

import java.sql.Date;
import java.sql.ResultSet;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@DisplayName("SavedJobService Unit Tests")
class SavedJobServiceTest {

    @Mock
    private SavedJobRepository savedJobRepository;

    @Mock
    private JdbcClient jdbcClient;

    private Clock fixedClock;
    private SavedJobService savedJobService;

    @BeforeEach
    void setUp() {
        // 2026-12-08T16:59:59Z == 2026-12-08 23:59:59+07:00
        fixedClock = Clock.fixed(Instant.parse("2026-12-08T16:59:59Z"), ZoneOffset.UTC);
        savedJobService = new SavedJobService(savedJobRepository, jdbcClient, fixedClock);
    }

    @Test
    @DisplayName("saveJob saves active job and returns totalSaved")
    @SuppressWarnings("unchecked")
    void saveJob_activeJob_savesAndReturnsStatus() {
        UUID userId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();

        var jobSpec = mock(JdbcClient.StatementSpec.class);
        var jobQuery = mock(JdbcClient.MappedQuerySpec.class);
        when(jdbcClient.sql(contains("SELECT status FROM jobs"))).thenReturn(jobSpec);
        when(jobSpec.param(any())).thenReturn(jobSpec);
        when(jobSpec.query(String.class)).thenReturn(jobQuery);
        when(jobQuery.optional()).thenReturn(Optional.of("active"));

        var countSpec = mock(JdbcClient.StatementSpec.class);
        var countQuery = mock(JdbcClient.MappedQuerySpec.class);
        when(jdbcClient.sql(contains("SELECT COUNT(*)"))).thenReturn(countSpec);
        when(countSpec.param(userId)).thenReturn(countSpec);
        when(countSpec.query(Long.class)).thenReturn(countQuery);
        when(countQuery.single()).thenReturn(1L);

        when(jdbcClient.sql(contains("INSERT INTO saved_jobs"))).thenReturn(jobSpec);
        when(jdbcClient.sql(contains("SELECT saved_at"))).thenReturn(jobSpec);
        when(jobSpec.param(any())).thenReturn(jobSpec);
        when(jobSpec.update()).thenReturn(1);
        when(jobSpec.query(Timestamp.class)).thenReturn(jobQuery);
        when(jobQuery.single()).thenReturn(Timestamp.from(Instant.parse("2026-12-08T16:59:59Z")));

        SavedJobStatusResponse response = savedJobService.saveJob(userId, jobId);

        assertThat(response.getJobId()).isEqualTo(jobId);
        assertThat(response.isSaved()).isTrue();
        assertThat(response.getSavedAt()).isEqualTo(Instant.parse("2026-12-08T16:59:59Z"));
        assertThat(response.getTotalSaved()).isEqualTo(1L);

        verify(jdbcClient).sql(org.mockito.ArgumentMatchers.argThat(sql ->
                sql.contains("ON CONFLICT (user_id, job_id) DO NOTHING")));
    }

    @Test
    @DisplayName("saveJob is idempotent when already saved or on concurrent duplicate insert")
    @SuppressWarnings("unchecked")
    void saveJob_idempotentAndConcurrentRaceSafe() {
        UUID userId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();
        Instant earlier = Instant.parse("2026-12-07T10:00:00Z");

        var jobSpec = mock(JdbcClient.StatementSpec.class);
        var jobQuery = mock(JdbcClient.MappedQuerySpec.class);
        when(jdbcClient.sql(contains("SELECT status FROM jobs"))).thenReturn(jobSpec);
        when(jobSpec.param(any())).thenReturn(jobSpec);
        when(jobSpec.query(String.class)).thenReturn(jobQuery);
        when(jobQuery.optional()).thenReturn(Optional.of("active"));

        var countSpec = mock(JdbcClient.StatementSpec.class);
        var countQuery = mock(JdbcClient.MappedQuerySpec.class);
        when(jdbcClient.sql(contains("SELECT COUNT(*)"))).thenReturn(countSpec);
        when(countSpec.param(userId)).thenReturn(countSpec);
        when(countSpec.query(Long.class)).thenReturn(countQuery);
        when(countQuery.single()).thenReturn(3L);

        when(jdbcClient.sql(contains("INSERT INTO saved_jobs"))).thenReturn(jobSpec);
        when(jdbcClient.sql(contains("SELECT saved_at"))).thenReturn(jobSpec);
        when(jobSpec.param(any())).thenReturn(jobSpec);
        when(jobSpec.update()).thenReturn(0);
        when(jobSpec.query(Timestamp.class)).thenReturn(jobQuery);
        when(jobQuery.single()).thenReturn(Timestamp.from(earlier));

        SavedJobStatusResponse response = savedJobService.saveJob(userId, jobId);

        assertThat(response.isSaved()).isTrue();
        assertThat(response.getSavedAt()).isEqualTo(earlier);
        assertThat(response.getTotalSaved()).isEqualTo(3L);
    }

    @Test
    @DisplayName("saveJob hides draft/pending/deleted jobs with JobNotFoundException and rejects closed/paused unsaved jobs")
    @SuppressWarnings("unchecked")
    void saveJob_visibilityPolicyEnforced() {
        UUID userId = UUID.randomUUID();
        UUID draftJobId = UUID.randomUUID();
        UUID closedJobId = UUID.randomUUID();

        var jobSpec = mock(JdbcClient.StatementSpec.class);
        var jobQuery = mock(JdbcClient.MappedQuerySpec.class);
        when(jdbcClient.sql(contains("SELECT status FROM jobs"))).thenReturn(jobSpec);
        when(jobSpec.param(any(UUID.class))).thenReturn(jobSpec);
        when(jobSpec.query(String.class)).thenReturn(jobQuery);

        when(jobQuery.optional()).thenReturn(Optional.of("draft"));
        assertThatThrownBy(() -> savedJobService.saveJob(userId, draftJobId))
                .isInstanceOf(JobNotFoundException.class);

        when(jobQuery.optional()).thenReturn(Optional.of("closed"));
        assertThatThrownBy(() -> savedJobService.saveJob(userId, closedJobId))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("not active");

        verify(jdbcClient, never()).sql(contains("INSERT INTO saved_jobs"));
    }

    @Test
    @DisplayName("removeSavedJob is idempotent and returns updated totalSaved")
    @SuppressWarnings("unchecked")
    void removeSavedJob_idempotent() {
        UUID userId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();

        var deleteSpec = mock(JdbcClient.StatementSpec.class);
        when(jdbcClient.sql(contains("DELETE FROM saved_jobs"))).thenReturn(deleteSpec);
        when(deleteSpec.param(any())).thenReturn(deleteSpec);
        when(deleteSpec.update()).thenReturn(1);

        var countSpec = mock(JdbcClient.StatementSpec.class);
        var countQuery = mock(JdbcClient.MappedQuerySpec.class);
        when(jdbcClient.sql(contains("SELECT COUNT(*)"))).thenReturn(countSpec);
        when(countSpec.param(userId)).thenReturn(countSpec);
        when(countSpec.query(Long.class)).thenReturn(countQuery);
        when(countQuery.single()).thenReturn(0L);

        SavedJobStatusResponse response = savedJobService.removeSavedJob(userId, jobId);

        assertThat(response.getJobId()).isEqualTo(jobId);
        assertThat(response.isSaved()).isFalse();
        assertThat(response.getSavedAt()).isNull();
        assertThat(response.getTotalSaved()).isZero();
        verify(jdbcClient).sql(contains("DELETE FROM saved_jobs"));
    }

    @Test
    @DisplayName("listSavedJobs applies visibility policy, onlyOpen/keyword filters, and Vietnam DATE acceptingApplications")
    @SuppressWarnings("unchecked")
    void listSavedJobs_filtersAndMapsAcceptingApplications() throws Exception {
        UUID userId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();
        UUID companyId = UUID.randomUUID();

        var countSpec = mock(JdbcClient.StatementSpec.class);
        var countQuery = mock(JdbcClient.MappedQuerySpec.class);
        when(jdbcClient.sql(contains("SELECT COUNT(*)"))).thenReturn(countSpec);
        when(countSpec.param(any())).thenReturn(countSpec);
        when(countSpec.query(Long.class)).thenReturn(countQuery);
        when(countQuery.single()).thenReturn(1L);

        var dataSpec = mock(JdbcClient.StatementSpec.class);
        when(jdbcClient.sql(contains("sj.saved_at"))).thenReturn(dataSpec);
        when(dataSpec.param(any())).thenReturn(dataSpec);
        when(dataSpec.query(any(RowMapper.class))).thenAnswer(inv -> {
            RowMapper<SavedJobItemResponse> mapper = inv.getArgument(0);
            ResultSet rs = mock(ResultSet.class);
            when(rs.getObject("job_id", UUID.class)).thenReturn(jobId);
            when(rs.getObject("company_id", UUID.class)).thenReturn(companyId);
            when(rs.getString("company_name")).thenReturn("Matcha Corp");
            when(rs.getString("category_name")).thenReturn("Backend");
            when(rs.getString("title")).thenReturn("Java Developer");
            when(rs.getString("slug")).thenReturn("java-developer");
            when(rs.getString("level")).thenReturn("Senior");
            when(rs.getString("work_type")).thenReturn("hybrid");
            when(rs.getString("location")).thenReturn("Ho Chi Minh");
            when(rs.getString("salary_mode")).thenReturn("range");
            when(rs.getObject("salary_min")).thenReturn(2000L);
            when(rs.getObject("salary_max")).thenReturn(3500L);
            when(rs.getString("salary_currency")).thenReturn("USD");
            when(rs.getString("status")).thenReturn("active");
            when(rs.getDate("deadline")).thenReturn(Date.valueOf(LocalDate.of(2026, 12, 8)));
            when(rs.getTimestamp("posted_at")).thenReturn(Timestamp.from(Instant.parse("2026-12-01T00:00:00Z")));
            when(rs.getTimestamp("saved_at")).thenReturn(Timestamp.from(Instant.parse("2026-12-08T10:00:00Z")));

            SavedJobItemResponse item = mapper.mapRow(rs, 0);
            var querySpec = mock(JdbcClient.MappedQuerySpec.class);
            when(querySpec.list()).thenReturn(List.of(item));
            return querySpec;
        });

        PageResponse<SavedJobItemResponse> page = savedJobService.listSavedJobs(userId, 0, 10, true, "Java");

        assertThat(page.getTotalElements()).isEqualTo(1L);
        assertThat(page.getTotalPages()).isEqualTo(1);
        assertThat(page.isLast()).isTrue();
        assertThat(page.getContent()).hasSize(1);
        SavedJobItemResponse item = page.getContent().get(0);
        assertThat(item.getJobId()).isEqualTo(jobId);
        assertThat(item.getCompanyName()).isEqualTo("Matcha Corp");
        assertThat(item.isAcceptingApplications()).isTrue();
    }

    @Test
    @DisplayName("countSavedJobs and getSavedJobIds isolate strictly by userId")
    @SuppressWarnings("unchecked")
    void countAndIds_isolatedByUserId() {
        UUID userA = UUID.randomUUID();
        UUID job1 = UUID.randomUUID();

        var countSpec = mock(JdbcClient.StatementSpec.class);
        var countQuery = mock(JdbcClient.MappedQuerySpec.class);
        when(jdbcClient.sql(contains("SELECT COUNT(*)"))).thenReturn(countSpec);
        when(countSpec.param(userA)).thenReturn(countSpec);
        when(countSpec.query(Long.class)).thenReturn(countQuery);
        when(countQuery.single()).thenReturn(1L);

        var idsSpec = mock(JdbcClient.StatementSpec.class);
        var idsQuery = mock(JdbcClient.MappedQuerySpec.class);
        when(jdbcClient.sql(contains("SELECT sj.job_id"))).thenReturn(idsSpec);
        when(idsSpec.param(userA)).thenReturn(idsSpec);
        when(idsSpec.query(UUID.class)).thenReturn(idsQuery);
        when(idsQuery.list()).thenReturn(List.of(job1));

        SavedJobCountResponse countRes = savedJobService.countSavedJobs(userA);
        SavedJobIdsResponse idsRes = savedJobService.getSavedJobIds(userA);

        assertThat(countRes.getCount()).isEqualTo(1L);
        assertThat(idsRes.getJobIds()).containsExactly(job1);
        assertThat(idsRes.getCount()).isEqualTo(1L);

        verify(jdbcClient).sql(org.mockito.ArgumentMatchers.argThat(sql ->
                sql.contains("SELECT sj.job_id")
                        && sql.matches("(?s).*\\)\\s+ORDER BY\\s+sj\\.saved_at DESC,\\s+sj\\.job_id ASC.*")));
    }
}
