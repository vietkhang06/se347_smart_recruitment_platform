package com.matchajob.user.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.ToString;

import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

/**
 * Allowlisted partial update payload for the authenticated user's base profile.
 *
 * <p>Only these four fields are ever writable. Privileged columns
 * ({@code email}, {@code role}, {@code status}, {@code is_verified}, {@code password_hash},
 * {@code id}, {@code deleted_at}) have no setter and are dropped by
 * {@code @JsonIgnoreProperties(ignoreUnknown = true)}, so a client cannot escalate
 * privileges by adding them to the JSON body.</p>
 */
@Schema(description = "Partial update request payload for the current authenticated user")
@Getter
@ToString
@NoArgsConstructor
@JsonIgnoreProperties(ignoreUnknown = true)
public class UpdateCurrentUserRequest {

    @Schema(description = "Display name", example = "Nguyen Van A", maxLength = 150)
    @JsonProperty("full_name")
    @JsonAlias({"fullName", "name"})
    @Size(max = 150, message = "Full name must not exceed 150 characters")
    private String fullName;

    @Schema(description = "Contact phone number", example = "+84901234567", maxLength = 20)
    @Size(max = 20, message = "Phone must not exceed 20 characters")
    @Pattern(regexp = "^$|^[+]?[0-9][0-9 .()\\-]{6,19}$", message = "Phone number is invalid")
    private String phone;

    @Schema(description = "Avatar image URL", example = "https://cdn.example.com/a.png", maxLength = 500)
    @JsonProperty("avatar_url")
    @JsonAlias("avatarUrl")
    @Size(max = 500, message = "Avatar URL must not exceed 500 characters")
    @Pattern(regexp = "^$|^https?://.+|^/api/v1/media/[0-9a-fA-F\\-]+(?:/content)?$", message = "Avatar URL must be an http(s) URL or media path")
    private String avatarUrl;

    @Schema(description = "Owned avatar media asset UUID (null to clear)", example = "550e8400-e29b-41d4-a716-446655440000")
    @JsonProperty("avatar_media_id")
    @JsonAlias("avatarMediaId")
    private UUID avatarMediaId;

    @Schema(description = "IANA timezone identifier", example = "Asia/Ho_Chi_Minh", maxLength = 50)
    @Size(max = 50, message = "Timezone must not exceed 50 characters")
    private String timezone;

    @JsonIgnore
    private final Set<String> presentFields = new HashSet<>();

    @JsonProperty("full_name")
    @JsonAlias({"fullName", "name"})
    public void setFullName(String fullName) {
        this.fullName = fullName;
        this.presentFields.add("full_name");
    }

    public void setPhone(String phone) {
        this.phone = phone;
        this.presentFields.add("phone");
    }

    @JsonProperty("avatar_url")
    @JsonAlias("avatarUrl")
    public void setAvatarUrl(String avatarUrl) {
        this.avatarUrl = avatarUrl;
        this.presentFields.add("avatar_url");
    }

    @JsonProperty("avatar_media_id")
    @JsonAlias("avatarMediaId")
    public void setAvatarMediaId(UUID avatarMediaId) {
        this.avatarMediaId = avatarMediaId;
        this.presentFields.add("avatar_media_id");
    }

    public void setTimezone(String timezone) {
        this.timezone = timezone;
        this.presentFields.add("timezone");
    }

    @JsonIgnore
    public boolean hasFullName() {
        return presentFields.contains("full_name");
    }

    @JsonIgnore
    public boolean hasPhone() {
        return presentFields.contains("phone");
    }

    @JsonIgnore
    public boolean hasAvatarUrl() {
        return presentFields.contains("avatar_url");
    }

    @JsonIgnore
    public boolean hasAvatarMediaId() {
        return presentFields.contains("avatar_media_id");
    }

    @JsonIgnore
    public boolean hasTimezone() {
        return presentFields.contains("timezone");
    }

    @JsonIgnore
    public boolean hasAnyUpdate() {
        return !presentFields.isEmpty();
    }
}
