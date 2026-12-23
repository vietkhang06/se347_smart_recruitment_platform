package com.matchajob.matching.controller;

import com.matchajob.matching.dto.MatchingResultResponse;
import com.matchajob.matching.model.MatchResult;
import com.matchajob.matching.service.MatchingResultMapper;
import com.matchajob.matching.service.MatchingService;
import com.matchajob.matching.service.MatchingException;
import com.matchajob.processing.model.ProcessingJob;
import com.matchajob.processing.service.ProcessingJobConflictException;
import com.matchajob.processing.service.ProcessingJobService;
import com.matchajob.security.ResourceOwnershipService;
import com.matchajob.security.SecurityUtils;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.net.URI;
import java.util.Optional;
import java.util.UUID;

@RestController
@RequestMapping("/v1/applications")
@Tag(name = "CV–JD Matching", description = "Retrieve and evaluate application-to-job matching results")
public class MatchController {

    private final MatchingService matchingService;
    private final MatchingResultMapper matchingResultMapper;
    private final ResourceOwnershipService resourceOwnershipService;
    private final ProcessingJobService processingJobService;

    @Autowired
    public MatchController(
            MatchingService matchingService,
            MatchingResultMapper matchingResultMapper,
            ResourceOwnershipService resourceOwnershipService,
            ProcessingJobService processingJobService) {
        this.matchingService = matchingService;
        this.matchingResultMapper = matchingResultMapper;
        this.resourceOwnershipService = resourceOwnershipService;
        this.processingJobService = processingJobService;
    }

    /** Compatibility constructor used by small controller unit tests. */
    public MatchController(MatchingService matchingService, ResourceOwnershipService resourceOwnershipService, ProcessingJobService processingJobService) {
        this(matchingService, new MatchingResultMapper(new com.fasterxml.jackson.databind.ObjectMapper()), resourceOwnershipService, processingJobService);
    }

    public MatchController(MatchingService matchingService, ProcessingJobService processingJobService) {
        this(matchingService, null, null, processingJobService);
    }

    @PostMapping("/{applicationId}/match")
    @Operation(
            summary = "Queue CV–JD matching for an application",
            description = "Idempotently ensures an async matching job exists for the application and returns 202 Accepted with the full MatchingResultResponse snapshot. Client should poll GET /v1/applications/{applicationId}/match until COMPLETED or FAILED.",
            responses = {
                    @ApiResponse(responseCode = "202", description = "Matching queued or current status snapshot", content = @Content(schema = @Schema(implementation = MatchingResultResponse.class))),
                    @ApiResponse(responseCode = "401", description = "Authentication required"),
                    @ApiResponse(responseCode = "403", description = "User cannot access this application"),
                    @ApiResponse(responseCode = "404", description = "Application not found"),
                    @ApiResponse(responseCode = "500", description = "Unexpected error creating matching job")
            })
    public ResponseEntity<MatchingResultResponse> triggerMatch(
            @Parameter(description = "Application ID whose saved CV snapshot is evaluated")
            @PathVariable UUID applicationId,
            Authentication authentication) {

        checkApplicationAccess(applicationId, authentication);
        String idempotencyKey = "app_match_" + applicationId;
        processingJobService.createJob(
                "APPLICATION_MATCHING", "application", applicationId, idempotencyKey);

        MatchingResultResponse response = matchingService.getMatchResultStatus(applicationId);
        return ResponseEntity.accepted().body(response);
    }

    @PostMapping("/{applicationId}/match/reanalyze")
    @Operation(
            summary = "Re-queue CV-JD matching for a failed or retry-exhausted application",
            description = "Resets a failed or retry-exhausted matching job back to PENDING and returns 202 Accepted with the updated status snapshot.",
            responses = {
                    @ApiResponse(responseCode = "202", description = "Matching re-queued", content = @Content(schema = @Schema(implementation = MatchingResultResponse.class))),
                    @ApiResponse(responseCode = "401", description = "Authentication required"),
                    @ApiResponse(responseCode = "403", description = "User cannot access this application"),
                    @ApiResponse(responseCode = "404", description = "Application not found"),
                    @ApiResponse(responseCode = "409", description = "Matching already completed or currently in progress")
            })
    public ResponseEntity<MatchingResultResponse> reanalyzeMatch(
            @Parameter(description = "Application ID whose saved CV snapshot should be re-evaluated")
            @PathVariable UUID applicationId,
            Authentication authentication) {

        checkApplicationAccess(applicationId, authentication);
        if (matchingService.getMatchResult(applicationId).isPresent()) {
            throw new MatchingException(
                    HttpStatus.CONFLICT,
                    "MATCHING_ALREADY_COMPLETED",
                    "Matching has already completed for this application.",
                    false,
                    null
            );
        }
        String idempotencyKey = "app_match_" + applicationId;
        processingJobService.requeueForReanalysis(
                "APPLICATION_MATCHING", "application", applicationId, idempotencyKey);

        MatchingResultResponse response = matchingService.getMatchResultStatus(applicationId);
        return ResponseEntity.accepted().body(response);
    }

    /**
     * Read result/status for an application. When no score has been saved yet, this endpoint
     * returns 200 with a PENDING/PROCESSING/FAILED/NOT_STARTED state and null scores.
     */
    @GetMapping("/{applicationId}/match")
    @Operation(
            summary = "Read CV–JD matching result or processing state",
            description = "Returns the persisted result when available. If no result exists yet, returns a status DTO with null scores instead of treating a valid application as not found.",
            responses = {
                    @ApiResponse(responseCode = "200", description = "Result or processing state", content = @Content(schema = @Schema(implementation = MatchingResultResponse.class))),
                    @ApiResponse(responseCode = "401", description = "Authentication required"),
                    @ApiResponse(responseCode = "403", description = "User cannot access this application"),
                    @ApiResponse(responseCode = "404", description = "Application not found"),
                    @ApiResponse(responseCode = "500", description = "Unexpected error reading matching result")
            })
    public ResponseEntity<MatchingResultResponse> getMatchResult(
            @Parameter(description = "Application ID")
            @PathVariable UUID applicationId,
            Authentication authentication) {

        checkApplicationAccess(applicationId, authentication);
        Optional<MatchResult> existing = matchingService.getMatchResult(applicationId);
        if (existing.isPresent()) {
            return ResponseEntity.ok(matchingResultMapper.fromEntity(existing.get()));
        }
        return ResponseEntity.ok(matchingService.getMatchResultStatus(applicationId));
    }

    @ExceptionHandler(MatchingException.class)
    public ResponseEntity<ProblemDetail> handleMatchingError(MatchingException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(exception.getStatus(), exception.getMessage());
        problem.setTitle("Matching request could not complete");
        problem.setType(URI.create("https://matchajob.com/errors/" + exception.getCode().toLowerCase().replace('_', '-')));
        problem.setProperty("code", exception.getCode());
        problem.setProperty("retryable", exception.isRetryable());
        problem.setProperty("retryAfter", exception.getRetryAfter());
        return ResponseEntity.status(exception.getStatus()).contentType(org.springframework.http.MediaType.APPLICATION_PROBLEM_JSON).body(problem);
    }

    @ExceptionHandler(ProcessingJobConflictException.class)
    public ResponseEntity<ProblemDetail> handleJobConflict(ProcessingJobConflictException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, exception.getMessage());
        problem.setTitle("Matching is currently in progress");
        problem.setType(URI.create("https://matchajob.com/errors/matching-in-progress"));
        problem.setProperty("code", "MATCHING_IN_PROGRESS");
        problem.setProperty("retryable", false);
        problem.setProperty("retryAfter", null);
        return ResponseEntity.status(HttpStatus.CONFLICT).contentType(org.springframework.http.MediaType.APPLICATION_PROBLEM_JSON).body(problem);
    }

    private void checkApplicationAccess(UUID applicationId, Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated()
                || authentication instanceof AnonymousAuthenticationToken) {
            throw new AccessDeniedException("Authentication is required to access this application.");
        }
        if (resourceOwnershipService == null) {
            throw new IllegalStateException("Application ownership service is not configured.");
        }
        UUID userId = SecurityUtils.extractUserId(authentication);
        resourceOwnershipService.checkApplicationAccess(userId, applicationId);
    }

    /** Programmatic compatibility overload for legacy service/integration tests. */
    public ResponseEntity<MatchingResultResponse> triggerMatch(
            UUID applicationId,
            UUID jobId,
            UUID cvVersionId,
            String jobTitle,
            String jobRequirements,
            String jobDescription) {
        MatchResult result = matchingService.evaluateMatch(
                applicationId, jobId, cvVersionId, jobTitle, jobRequirements, jobDescription);
        return ResponseEntity.ok(matchingResultMapper.fromEntity(result));
    }

    /** Programmatic compatibility overload for controller tests. */
    public ResponseEntity<MatchingResultResponse> getMatchResult(UUID applicationId) {
        Optional<MatchResult> result = matchingService.getMatchResult(applicationId);
        return result.map(value -> ResponseEntity.ok(matchingResultMapper.fromEntity(value)))
                .orElseGet(() -> ResponseEntity.ok(matchingService.getMatchResultStatus(applicationId)));
    }
}
