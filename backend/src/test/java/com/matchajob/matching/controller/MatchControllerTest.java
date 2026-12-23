package com.matchajob.matching.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.matching.dto.MatchingResultResponse;
import com.matchajob.matching.model.MatchResult;
import com.matchajob.matching.service.MatchingException;
import com.matchajob.matching.service.MatchingResultMapper;
import com.matchajob.matching.service.MatchingService;
import com.matchajob.processing.model.ProcessingJob;
import com.matchajob.processing.service.ProcessingJobService;
import com.matchajob.security.ResourceOwnershipService;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class MatchControllerTest {

    @Test
    void rejectsUnauthenticatedMatchingReadBeforeCallingService() {
        MatchingService matchingService = mock(MatchingService.class);
        ResourceOwnershipService ownershipService = mock(ResourceOwnershipService.class);
        MatchController controller = new MatchController(
                matchingService,
                new MatchingResultMapper(new ObjectMapper()),
                ownershipService,
                mock(ProcessingJobService.class));

        assertThatThrownBy(() -> controller.getMatchResult(UUID.randomUUID(), null))
                .isInstanceOf(AccessDeniedException.class);
        verifyNoInteractions(matchingService, ownershipService);
    }

    @Test
    void rejectsUnauthenticatedMatchingTriggerBeforeCallingServices() {
        MatchingService matchingService = mock(MatchingService.class);
        ResourceOwnershipService ownershipService = mock(ResourceOwnershipService.class);
        ProcessingJobService processingJobService = mock(ProcessingJobService.class);
        MatchController controller = new MatchController(
                matchingService,
                new MatchingResultMapper(new ObjectMapper()),
                ownershipService,
                processingJobService);

        assertThatThrownBy(() -> controller.triggerMatch(UUID.randomUUID(), null))
                .isInstanceOf(AccessDeniedException.class);
        verifyNoInteractions(matchingService, ownershipService, processingJobService);
    }

    @Test
    void triggerMatchEnqueuesIdempotentlyAndReturnsCanonicalStatusDto() {
        UUID applicationId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();
        UUID cvVersionId = UUID.randomUUID();
        UUID processingJobId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();

        MatchingService matchingService = mock(MatchingService.class);
        ResourceOwnershipService ownershipService = mock(ResourceOwnershipService.class);
        ProcessingJobService processingJobService = mock(ProcessingJobService.class);

        when(processingJobService.createJob(
                "APPLICATION_MATCHING", "application", applicationId, "app_match_" + applicationId))
                .thenReturn(ProcessingJob.builder().id(processingJobId).status("PENDING").build());

        MatchingResultResponse snapshot = MatchingResultResponse.builder()
                .applicationId(applicationId)
                .jobId(jobId)
                .cvVersionId(cvVersionId)
                .status("PENDING")
                .criteriaScores(Map.of())
                .matchedSkills(List.of())
                .missingSkills(List.of())
                .breakdown(Map.of())
                .processingJobId(processingJobId)
                .message("Matching has been queued and is waiting to be processed.")
                .retryable(true)
                .attemptCount(0)
                .maxAttempts(3)
                .build();
        when(matchingService.getMatchResultStatus(applicationId)).thenReturn(snapshot);

        MatchController controller = new MatchController(
                matchingService,
                new MatchingResultMapper(new ObjectMapper()),
                ownershipService,
                processingJobService);

        Authentication auth = new UsernamePasswordAuthenticationToken(userId, null, List.of());

        var response = controller.triggerMatch(applicationId, auth);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        assertThat(response.getBody()).isSameAs(snapshot);
        assertThat(response.getBody().getJobId()).isEqualTo(jobId);
        assertThat(response.getBody().getCriteriaScores()).isNotNull();
        assertThat(response.getBody().getMatchedSkills()).isNotNull();
        assertThat(response.getBody().getMissingSkills()).isNotNull();
        assertThat(response.getBody().getBreakdown()).isNotNull();
        verify(ownershipService).checkApplicationAccess(userId, applicationId);
        verify(processingJobService).createJob(
                "APPLICATION_MATCHING", "application", applicationId, "app_match_" + applicationId);
        verify(matchingService).getMatchResultStatus(applicationId);
    }

    @Test
    void repeatedTriggerAfterFailedKeepsSameJobAndNonRetryableState() {
        UUID applicationId = UUID.randomUUID();
        UUID jobId = UUID.randomUUID();
        UUID cvVersionId = UUID.randomUUID();
        UUID processingJobId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();

        MatchingService matchingService = mock(MatchingService.class);
        ResourceOwnershipService ownershipService = mock(ResourceOwnershipService.class);
        ProcessingJobService processingJobService = mock(ProcessingJobService.class);

        when(processingJobService.createJob(
                "APPLICATION_MATCHING", "application", applicationId, "app_match_" + applicationId))
                .thenReturn(ProcessingJob.builder().id(processingJobId).status("FAILED").attemptCount(3).maxAttempts(3).build());

        MatchingResultResponse failedSnapshot = MatchingResultResponse.builder()
                .applicationId(applicationId)
                .jobId(jobId)
                .cvVersionId(cvVersionId)
                .status("FAILED")
                .criteriaScores(Map.of())
                .matchedSkills(List.of())
                .missingSkills(List.of())
                .breakdown(Map.of())
                .processingJobId(processingJobId)
                .message("Matching failed after exhausting available attempts. No saved result is available.")
                .retryable(false)
                .attemptCount(3)
                .maxAttempts(3)
                .build();
        when(matchingService.getMatchResultStatus(applicationId)).thenReturn(failedSnapshot);

        MatchController controller = new MatchController(
                matchingService,
                new MatchingResultMapper(new ObjectMapper()),
                ownershipService,
                processingJobService);
        Authentication auth = new UsernamePasswordAuthenticationToken(userId, null, List.of());

        var response = controller.triggerMatch(applicationId, auth);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        assertThat(response.getBody().getStatus()).isEqualTo("FAILED");
        assertThat(response.getBody().getProcessingJobId()).isEqualTo(processingJobId);
        assertThat(response.getBody().getAttemptCount()).isEqualTo(3);
        assertThat(response.getBody().getMaxAttempts()).isEqualTo(3);
        assertThat(response.getBody().isRetryable()).isFalse();
        assertThat(response.getBody().getMessage()).doesNotContain("retry when available");
    }

    @Test
    void reanalyzeMatchRequeuesAndReturnsAcceptedStatus() {
        UUID applicationId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        MatchingService matchingService = mock(MatchingService.class);
        ResourceOwnershipService ownershipService = mock(ResourceOwnershipService.class);
        ProcessingJobService processingJobService = mock(ProcessingJobService.class);

        when(matchingService.getMatchResult(applicationId)).thenReturn(Optional.empty());
        MatchingResultResponse queued = MatchingResultResponse.builder()
                .applicationId(applicationId)
                .status("PENDING")
                .attemptCount(0)
                .maxAttempts(3)
                .build();
        when(matchingService.getMatchResultStatus(applicationId)).thenReturn(queued);

        MatchController controller = new MatchController(
                matchingService,
                new MatchingResultMapper(new ObjectMapper()),
                ownershipService,
                processingJobService);
        Authentication auth = new UsernamePasswordAuthenticationToken(userId, null, List.of());

        var response = controller.reanalyzeMatch(applicationId, auth);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        assertThat(response.getBody()).isSameAs(queued);
        verify(processingJobService).requeueForReanalysis(
                "APPLICATION_MATCHING", "application", applicationId, "app_match_" + applicationId);
    }

    @Test
    void reanalyzeMatchRejectsWhenMatchResultAlreadyExists() {
        UUID applicationId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        MatchingService matchingService = mock(MatchingService.class);
        ResourceOwnershipService ownershipService = mock(ResourceOwnershipService.class);
        ProcessingJobService processingJobService = mock(ProcessingJobService.class);

        when(matchingService.getMatchResult(applicationId))
                .thenReturn(Optional.of(MatchResult.builder().applicationId(applicationId).build()));

        MatchController controller = new MatchController(
                matchingService,
                new MatchingResultMapper(new ObjectMapper()),
                ownershipService,
                processingJobService);
        Authentication auth = new UsernamePasswordAuthenticationToken(userId, null, List.of());

        assertThatThrownBy(() -> controller.reanalyzeMatch(applicationId, auth))
                .isInstanceOf(MatchingException.class);
        verifyNoInteractions(processingJobService);
    }
}
