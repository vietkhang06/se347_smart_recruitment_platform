package com.matchajob.user.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.Collections;
import java.util.List;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UserProfileResponse {

    private UUID id;

    private String email;

    @JsonProperty("full_name")
    private String fullName;

    private String phone;

    @JsonProperty("avatar_url")
    private String avatarUrl;

    @JsonProperty("avatar_media_id")
    private UUID avatarMediaId;

    private String timezone;

    private String role;

    private String status;

    @JsonProperty("is_verified")
    private Boolean isVerified;

    @Builder.Default
    @JsonProperty("companies")
    private List<CompanySummaryResponse> companies = Collections.emptyList();
}
