package com.matchajob.media.controller;

import com.matchajob.media.dto.MediaUploadResponse;
import com.matchajob.media.service.MediaService;
import com.matchajob.security.AuthRateLimiter;
import com.matchajob.security.SecurityUtils;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.time.Duration;
import java.util.UUID;

@Tag(name = "Media", description = "Image upload and retrieval for user avatars and company logos/covers")
@RestController
@RequestMapping("/v1/media")
@RequiredArgsConstructor
public class MediaController {

    private final MediaService mediaService;
    private final AuthRateLimiter rateLimiter;

    @Operation(summary = "Upload image media asset", security = @SecurityRequirement(name = "BearerAuth"))
    @PostMapping(value = "/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<MediaUploadResponse> upload(
            Authentication authentication,
            @RequestParam("file") MultipartFile file,
            @RequestParam("media_type") String mediaType,
            @RequestParam(value = "company_id", required = false) UUID companyId
    ) throws IOException {
        UUID userId = SecurityUtils.extractUserId(authentication);
        rateLimiter.checkAndConsume("media-upload:user:" + userId, 30, Duration.ofMinutes(10));
        MediaUploadResponse response = mediaService.uploadMedia(userId, file, mediaType, companyId);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @Operation(summary = "Read media asset content")
    @GetMapping("/{id}")
    public ResponseEntity<Resource> getMedia(@PathVariable UUID id) throws IOException {
        MediaService.LoadedMedia loaded = mediaService.loadMediaContent(id);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(loaded.asset().getMimeType()))
                .contentLength(loaded.resource().contentLength())
                .header("X-Content-Type-Options", "nosniff")
                .cacheControl(CacheControl.noCache())
                .body(loaded.resource());
    }
}
