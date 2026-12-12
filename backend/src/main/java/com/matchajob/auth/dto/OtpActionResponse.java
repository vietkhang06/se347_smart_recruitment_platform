package com.matchajob.auth.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class OtpActionResponse {

    private String message;

    private String status;

    @JsonProperty("is_verified")
    private Boolean isVerified;

    @JsonProperty("cooldown_seconds")
    private Integer cooldownSeconds;

    @JsonProperty("expires_in_minutes")
    private Integer expiresInMinutes;

    @JsonProperty("verified_at")
    private Instant verifiedAt;
}
