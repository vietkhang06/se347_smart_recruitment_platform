package com.matchajob.media.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.matchajob.media.model.MediaAsset;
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
public class MediaUploadResponse {

    private UUID id;

    @JsonProperty("media_type")
    private String mediaType;

    @JsonProperty("company_id")
    private UUID companyId;

    @JsonProperty("public_url")
    private String publicUrl;

    @JsonProperty("mime_type")
    private String mimeType;

    @JsonProperty("file_size_bytes")
    private Long fileSizeBytes;

    @JsonProperty("created_at")
    private Instant createdAt;

    public static MediaUploadResponse from(MediaAsset asset) {
        return MediaUploadResponse.builder()
                .id(asset.getId())
                .mediaType(asset.getMediaType())
                .companyId(asset.getCompanyId())
                .publicUrl(asset.getPublicUrl())
                .mimeType(asset.getMimeType())
                .fileSizeBytes(asset.getFileSizeBytes())
                .createdAt(asset.getCreatedAt())
                .build();
    }
}
