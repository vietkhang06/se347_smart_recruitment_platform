package com.matchajob.api.recruitment.controller;

import com.matchajob.api.recruitment.dto.JobDetailResponse;
import com.matchajob.api.recruitment.dto.JobSearchCriteria;
import com.matchajob.api.recruitment.dto.JobSummaryResponse;
import com.matchajob.api.recruitment.dto.PageResponse;
import com.matchajob.api.recruitment.service.JobService;
import com.matchajob.security.ResourceOwnershipService;
import com.matchajob.security.SecurityUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/v1/jobs")
public class JobController {

    private final JobService jobService;
    private final ResourceOwnershipService resourceOwnershipService;

    public JobController(JobService jobService) {
        this(jobService, null);
    }

    @Autowired
    public JobController(
            JobService jobService,
            @Autowired(required = false) ResourceOwnershipService resourceOwnershipService
    ) {
        this.jobService = jobService;
        this.resourceOwnershipService = resourceOwnershipService;
    }

    @GetMapping
    public ResponseEntity<PageResponse<JobSummaryResponse>> searchJobs(
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) UUID categoryId,
            @RequestParam(required = false) String level,
            @RequestParam(required = false) String workType,
            @RequestParam(required = false) String location,
            @RequestParam(required = false) Long salaryMin,
            @RequestParam(required = false) Long salaryMax,
            @RequestParam(required = false) List<UUID> skillIds,
            @RequestParam(required = false) String sortBy,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "10") int size) {

        JobSearchCriteria criteria = JobSearchCriteria.builder()
                .keyword(keyword)
                .categoryId(categoryId)
                .level(level)
                .workType(workType)
                .location(location)
                .salaryMin(salaryMin)
                .salaryMax(salaryMax)
                .skillIds(skillIds)
                .sortBy(sortBy)
                .page(page)
                .size(size)
                .build();

        return ResponseEntity.ok(jobService.searchJobs(criteria));
    }

    @GetMapping("/{id}")
    public ResponseEntity<JobDetailResponse> getJobDetail(
            @PathVariable UUID id,
            Authentication authentication) {
        JobDetailResponse detail = jobService.getJobDetail(id);
        boolean isPublicActive = detail != null && "active".equalsIgnoreCase(detail.getStatus());

        if (!isPublicActive) {
            boolean isAnonymous = authentication == null
                    || !authentication.isAuthenticated()
                    || authentication instanceof AnonymousAuthenticationToken;
            if (isAnonymous) {
                throw new ResponseStatusException(
                        HttpStatus.UNAUTHORIZED,
                        "Full authentication is required to access non-active job details"
                );
            }
            if (!SecurityUtils.hasRole(authentication, "ADMIN") && resourceOwnershipService != null) {
                UUID userId = SecurityUtils.extractUserId(authentication);
                resourceOwnershipService.checkEmployerJobOwnership(userId, id);
            }
        }

        return ResponseEntity.ok(detail);
    }
}
