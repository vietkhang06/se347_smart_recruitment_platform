package com.matchajob.savedjob.controller;

import com.matchajob.api.recruitment.dto.PageResponse;
import com.matchajob.api.recruitment.exception.JobNotFoundException;
import com.matchajob.savedjob.dto.SavedJobCountResponse;
import com.matchajob.savedjob.dto.SavedJobIdsResponse;
import com.matchajob.savedjob.dto.SavedJobItemResponse;
import com.matchajob.savedjob.dto.SavedJobStatusResponse;
import com.matchajob.savedjob.service.SavedJobService;
import com.matchajob.security.SecurityUtils;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.net.URI;
import java.util.UUID;

@RestController
@RequestMapping("/v1/saved-jobs")
public class SavedJobController {

    private final SavedJobService savedJobService;

    public SavedJobController(SavedJobService savedJobService) {
        this.savedJobService = savedJobService;
    }

    @PutMapping("/{jobId}")
    public ResponseEntity<SavedJobStatusResponse> saveJobPut(
            @PathVariable UUID jobId,
            Authentication authentication) {
        UUID userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(savedJobService.saveJob(userId, jobId));
    }

    @PostMapping("/{jobId}")
    public ResponseEntity<SavedJobStatusResponse> saveJobPost(
            @PathVariable UUID jobId,
            Authentication authentication) {
        UUID userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(savedJobService.saveJob(userId, jobId));
    }

    @DeleteMapping("/{jobId}")
    public ResponseEntity<SavedJobStatusResponse> removeSavedJob(
            @PathVariable UUID jobId,
            Authentication authentication) {
        UUID userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(savedJobService.removeSavedJob(userId, jobId));
    }

    @GetMapping
    public ResponseEntity<PageResponse<SavedJobItemResponse>> listSavedJobs(
            Authentication authentication,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "10") int size,
            @RequestParam(defaultValue = "false") boolean onlyOpen,
            @RequestParam(required = false) String keyword) {
        UUID userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(savedJobService.listSavedJobs(userId, page, size, onlyOpen, keyword));
    }

    @GetMapping("/count")
    public ResponseEntity<SavedJobCountResponse> countSavedJobs(Authentication authentication) {
        UUID userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(savedJobService.countSavedJobs(userId));
    }

    @GetMapping("/ids")
    public ResponseEntity<SavedJobIdsResponse> getSavedJobIds(Authentication authentication) {
        UUID userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(savedJobService.getSavedJobIds(userId));
    }

    @ExceptionHandler(JobNotFoundException.class)
    public ResponseEntity<ProblemDetail> handleJobNotFound(JobNotFoundException ex) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
        problem.setTitle("Not Found");
        problem.setType(URI.create("about:blank"));
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(problem);
    }

    @ExceptionHandler(IllegalStateException.class)
    public ResponseEntity<ProblemDetail> handleIllegalState(IllegalStateException ex) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, ex.getMessage());
        problem.setTitle("Invalid Operation");
        problem.setType(URI.create("about:blank"));
        return ResponseEntity.badRequest().body(problem);
    }
}
