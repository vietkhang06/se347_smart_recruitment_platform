package com.matchajob.savedjob.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SavedJobStatusResponse {
    private UUID jobId;
    private boolean saved;
    private Instant savedAt;
    private long totalSaved;
}
