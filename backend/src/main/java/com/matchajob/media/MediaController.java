package com.matchajob.media;

import com.matchajob.security.SecurityUtils;
import org.springframework.core.io.Resource;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import java.io.IOException;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/v1/media")
public class MediaController {
    private final MediaService service;
    private final com.matchajob.media.service.MediaService mediaAssets;
    public MediaController(MediaService service, com.matchajob.media.service.MediaService mediaAssets) {
        this.service = service;
        this.mediaAssets = mediaAssets;
    }

    @PostMapping(consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasAnyRole('CANDIDATE','EMPLOYER')")
    public ResponseEntity<Map<String,Object>> upload(Authentication auth, @RequestParam String purpose, @RequestParam MultipartFile file) throws IOException {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.upload(SecurityUtils.extractUserId(auth), purpose, file).response());
    }
    @GetMapping("/{id}/metadata")
    public Map<String,Object> metadata(@PathVariable UUID id, Authentication auth) {
        return service.metadata(id, SecurityUtils.extractUserId(auth)).response();
    }
    @GetMapping("/{id}/content")
    public ResponseEntity<Resource> content(@PathVariable UUID id) throws IOException {
        var object = service.find(id, false);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(object.mimeType()))
                .contentLength(object.sizeBytes()).cacheControl(CacheControl.noStore())
                .header("X-Content-Type-Options", "nosniff")
                .header("Content-Security-Policy", "default-src 'none'; sandbox")
                .body(service.content(object));
    }
    @DeleteMapping("/{id}")
    @PreAuthorize("hasAnyRole('CANDIDATE','EMPLOYER')")
    public ResponseEntity<Void> delete(@PathVariable UUID id, Authentication auth) {
        UUID userId = SecurityUtils.extractUserId(auth);
        if (!mediaAssets.deleteIfAssetExists(id, userId)) service.delete(id, userId);
        return ResponseEntity.noContent().build();
    }
    @ExceptionHandler(MediaException.class)
    public ResponseEntity<ProblemDetail> error(MediaException e) {
        var problem = ProblemDetail.forStatusAndDetail(e.status(),e.getMessage());
        problem.setType(java.net.URI.create("https://matchajob.com/errors/media-error"));
        problem.setProperty("timestamp", java.time.Instant.now().toString());
        problem.setProperty("code", "MEDIA_"+e.status().name());
        return ResponseEntity.status(e.status()).body(problem);
    }
}
