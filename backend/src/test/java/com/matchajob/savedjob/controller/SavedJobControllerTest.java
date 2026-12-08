package com.matchajob.savedjob.controller;

import com.matchajob.api.recruitment.dto.PageResponse;
import com.matchajob.api.recruitment.exception.JobNotFoundException;
import com.matchajob.savedjob.dto.SavedJobCountResponse;
import com.matchajob.savedjob.dto.SavedJobIdsResponse;
import com.matchajob.savedjob.dto.SavedJobItemResponse;
import com.matchajob.savedjob.dto.SavedJobStatusResponse;
import com.matchajob.savedjob.service.SavedJobService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@DisplayName("SavedJobController Unit Tests")
class SavedJobControllerTest {

    private SavedJobService savedJobService;
    private SavedJobController controller;

    @BeforeEach
    void setUp() {
        savedJobService = mock(SavedJobService.class);
        controller = new SavedJobController(savedJobService);
    }

    @Test
    @DisplayName("saveJobPut, saveJobPost, and removeSavedJob derive userId from Authentication")
    void saveAndRemove_useAuthenticatedUser() {
        UUID userId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();
        Authentication auth = new UsernamePasswordAuthenticationToken(userId.toString(), null, List.of());

        SavedJobStatusResponse savedStatus = SavedJobStatusResponse.builder()
                .jobId(jobId).saved(true).savedAt(Instant.now()).totalSaved(1L).build();
        when(savedJobService.saveJob(userId, jobId)).thenReturn(savedStatus);

        assertThat(controller.saveJobPut(jobId, auth).getBody()).isEqualTo(savedStatus);
        assertThat(controller.saveJobPost(jobId, auth).getBody()).isEqualTo(savedStatus);

        SavedJobStatusResponse removedStatus = SavedJobStatusResponse.builder()
                .jobId(jobId).saved(false).savedAt(null).totalSaved(0L).build();
        when(savedJobService.removeSavedJob(userId, jobId)).thenReturn(removedStatus);

        assertThat(controller.removeSavedJob(jobId, auth).getBody()).isEqualTo(removedStatus);
        verify(savedJobService).removeSavedJob(userId, jobId);
    }

    @Test
    @DisplayName("listSavedJobs, countSavedJobs, and getSavedJobIds delegate with authenticated userId")
    void listCountIds_delegateCorrectly() {
        UUID userId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();
        Authentication auth = new UsernamePasswordAuthenticationToken(userId.toString(), null, List.of());

        PageResponse<SavedJobItemResponse> page = PageResponse.<SavedJobItemResponse>builder()
                .content(List.of(SavedJobItemResponse.builder().jobId(jobId).title("Backend").build()))
                .page(0).size(10).totalElements(1L).totalPages(1).last(true).build();
        when(savedJobService.listSavedJobs(userId, 0, 10, true, "Backend")).thenReturn(page);
        when(savedJobService.countSavedJobs(userId)).thenReturn(new SavedJobCountResponse(1L));
        when(savedJobService.getSavedJobIds(userId)).thenReturn(new SavedJobIdsResponse(List.of(jobId), 1L));

        assertThat(controller.listSavedJobs(auth, 0, 10, true, "Backend").getBody()).isEqualTo(page);
        assertThat(controller.countSavedJobs(auth).getBody().getCount()).isEqualTo(1L);
        assertThat(controller.getSavedJobIds(auth).getBody().getJobIds()).containsExactly(jobId);
    }

    @Test
    @DisplayName("Exception handlers return 404 for JobNotFoundException and 400 for IllegalStateException")
    void exceptionHandlers_returnProblemDetails() {
        UUID jobId = UUID.randomUUID();
        ResponseEntity<ProblemDetail> notFound = controller.handleJobNotFound(new JobNotFoundException(jobId));
        assertThat(notFound.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);

        ResponseEntity<ProblemDetail> badRequest = controller.handleIllegalState(new IllegalStateException("Job is closed"));
        assertThat(badRequest.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
    }
}
