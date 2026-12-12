package com.matchajob.savedjob.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SavedJobItemResponse {
    private UUID jobId;
    private UUID companyId;
    private String companyName;
    private String categoryName;
    private String title;
    private String slug;
    private String level;
    private String workType;
    private String location;
    private String salaryMode;
    private Long salaryMin;
    private Long salaryMax;
    private String salaryCurrency;
    private String status;
    private LocalDate deadline;
    private Instant postedAt;
    private Instant savedAt;
    private boolean acceptingApplications;
}
