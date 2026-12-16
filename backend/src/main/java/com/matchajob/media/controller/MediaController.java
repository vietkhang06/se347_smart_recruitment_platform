package com.matchajob.media.controller;

import com.matchajob.media.dto.MediaUploadResponse;
import com.matchajob.media.service.MediaService;
import com.matchajob.security.AuthRateLimiter;
import com.matchajob.security.SecurityUtils;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.NoSuchElementException;
import java.util.UUID;

@Tag(name = "Media", description = "Image upload and retrieval for user avatars and company logos/covers")
@RestController("mediaAssetController")
@RequestMapping("/v1/media")
@RequiredArgsConstructor
public class MediaController {

    private final MediaService mediaService;
    private final AuthRateLimiter rateLimiter;
    private final ObjectProvider<com.matchajob.media.MediaService> legacyMediaObjectServiceProvider;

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
    public ResponseEntity<?> getMedia(@PathVariable UUID id, Authentication authentication) throws IOException {
        try {
            MediaService.LoadedMedia loaded = mediaService.loadMediaContent(id);
            return ResponseEntity.ok()
                    .contentType(MediaType.parseMediaType(loaded.asset().getMimeType()))
                    .contentLength(loaded.resource().contentLength())
                    .header("X-Content-Type-Options", "nosniff")
                    .cacheControl(CacheControl.noCache())
                    .body(loaded.resource());
        } catch (NoSuchElementException ex) {
            com.matchajob.media.MediaService legacyService = legacyMediaObjectServiceProvider.getIfAvailable();
            if (legacyService != null && authentication != null) {
                try {
                    return ResponseEntity.ok(
                            legacyService.metadata(id, SecurityUtils.extractUserId(authentication)).response()
                    );
                } catch (com.matchajob.media.MediaException mediaEx) {
                    ProblemDetail problem = ProblemDetail.forStatusAndDetail(mediaEx.status(), mediaEx.getMessage());
                    problem.setType(URI.create("https://matchajob.com/errors/media-error"));
                    problem.setProperty("timestamp", Instant.now().toString());
                    problem.setProperty("code", "MEDIA_" + mediaEx.status().name());
                    return ResponseEntity.status(mediaEx.status()).body(problem);
                }
            }
            throw ex;
        }
    }
}
