package com.matchajob.admin.controller;

import com.matchajob.processing.dto.ProcessingJobResponse;
import com.matchajob.processing.model.ProcessingJob;
import com.matchajob.processing.service.ProcessingJobConflictException;
import com.matchajob.processing.service.ProcessingJobService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@Tag(name = "Admin Processing Jobs", description = "Administrative Dead Letter Queue and job re-analysis operations")
@RestController
@RequestMapping("/v1/admin/processing-jobs")
@PreAuthorize("hasRole('ADMIN')")
@RequiredArgsConstructor
public class AdminProcessingJobController {

    private final ProcessingJobService processingJobService;

    @Operation(
            summary = "List failed processing jobs",
            description = "Returns FAILED jobs (Dead Letter Queue) ordered by most recently updated.",
            security = @SecurityRequirement(name = "BearerAuth")
    )
    @GetMapping("/failed")
    public ResponseEntity<List<ProcessingJobResponse>> listFailedJobs(
            @RequestParam(required = false) String jobType,
            @RequestParam(defaultValue = "50") int limit) {
        List<ProcessingJobResponse> results = processingJobService.listFailedJobs(jobType, limit)
                .stream()
                .map(ProcessingJobResponse::from)
                .toList();
        return ResponseEntity.ok(results);
    }

    @Operation(
            summary = "Requeue a specific processing job",
            description = "Resets a failed, retry-exhausted, or lease-expired job back to PENDING.",
            security = @SecurityRequirement(name = "BearerAuth")
    )
    @PostMapping("/{id}/requeue")
    public ResponseEntity<ProcessingJobResponse> requeueJob(@PathVariable UUID id) {
        ProcessingJob job = processingJobService.requeueById(id);
        return ResponseEntity.accepted().body(ProcessingJobResponse.from(job));
    }

    @Operation(
            summary = "Bulk requeue failed processing jobs",
            description = "Resets FAILED jobs (optionally filtered by jobType) back to PENDING.",
            security = @SecurityRequirement(name = "BearerAuth")
    )
    @PostMapping("/requeue-failed")
    public ResponseEntity<Map<String, Object>> requeueFailedJobs(
            @RequestParam(required = false) String jobType,
            @RequestParam(defaultValue = "200") int limit) {
        int requeuedCount = processingJobService.requeueFailedJobs(jobType, limit);
        return ResponseEntity.accepted().body(Map.of("requeuedCount", requeuedCount));
    }

    @ExceptionHandler(ProcessingJobConflictException.class)
    public ResponseEntity<ProblemDetail> handleConflict(ProcessingJobConflictException ex) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, ex.getMessage());
        problem.setTitle("Processing job conflict");
        return ResponseEntity.status(HttpStatus.CONFLICT).body(problem);
    }
}
