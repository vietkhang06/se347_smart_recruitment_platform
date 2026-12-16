package com.matchajob.media.service;

import com.matchajob.media.dto.MediaUploadResponse;
import com.matchajob.media.model.MediaAsset;
import com.matchajob.media.repository.MediaAssetRepository;
import com.matchajob.security.ResourceOwnershipService;
import com.matchajob.user.model.User;
import com.matchajob.user.repository.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.PathResource;
import org.springframework.core.io.Resource;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Instant;
import java.util.Locale;
import java.util.NoSuchElementException;
import java.util.Set;
import java.util.UUID;

@Slf4j
@Service("mediaAssetService")
public class MediaService {

    public static final String TYPE_USER_AVATAR = "user_avatar";
    public static final String TYPE_COMPANY_LOGO = "company_logo";
    public static final String TYPE_COMPANY_COVER = "company_cover";

    private static final long MAX_IMAGE_BYTES = 5L * 1024L * 1024L;
    private static final Set<String> ALLOWED_TYPES = Set.of(TYPE_USER_AVATAR, TYPE_COMPANY_LOGO, TYPE_COMPANY_COVER);

    private final MediaAssetRepository mediaAssetRepository;
    private final UserRepository userRepository;
    private final ResourceOwnershipService resourceOwnershipService;
    private final Path uploadRoot;

    public MediaService(
            MediaAssetRepository mediaAssetRepository,
            UserRepository userRepository,
            ResourceOwnershipService resourceOwnershipService,
            @Value("${matchajob.media.upload-dir:target/uploads/media}") String uploadDir
    ) {
        this.mediaAssetRepository = mediaAssetRepository;
        this.userRepository = userRepository;
        this.resourceOwnershipService = resourceOwnershipService;
        this.uploadRoot = Paths.get(uploadDir).toAbsolutePath().normalize();
    }

    @Transactional(rollbackFor = Exception.class)
    public MediaUploadResponse uploadMedia(
            UUID userId,
            MultipartFile file,
            String rawMediaType,
            UUID companyId
    ) throws IOException {
        if (userId == null) {
            throw new AccessDeniedException("Authentication required to upload media");
        }
        User actor = userRepository.findById(userId)
                .filter(u -> u.getDeletedAt() == null && "active".equalsIgnoreCase(u.getStatus()))
                .orElseThrow(() -> new AccessDeniedException("User is not active"));

        String mediaType = rawMediaType != null ? rawMediaType.trim().toLowerCase(Locale.ROOT) : "";
        if (!ALLOWED_TYPES.contains(mediaType)) {
            throw new IllegalArgumentException("media_type must be one of: user_avatar, company_logo, company_cover");
        }

        if (TYPE_COMPANY_LOGO.equals(mediaType) || TYPE_COMPANY_COVER.equals(mediaType)) {
            if (!"employer".equalsIgnoreCase(actor.getRole())) {
                throw new AccessDeniedException("Only EMPLOYER users can upload company media");
            }
            if (companyId == null) {
                throw new IllegalArgumentException("company_id is required for company_logo and company_cover");
            }
            resourceOwnershipService.checkEmployerCompanyOwnership(userId, companyId);
        }

        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Image file must not be empty");
        }
        if (file.getSize() > MAX_IMAGE_BYTES) {
            throw new IllegalArgumentException("Image file size must not exceed 5 MB");
        }

        byte[] bytes = file.getBytes();
        String detectedMime = detectSafeImageMime(bytes);
        String extension = extensionForMime(detectedMime);

        UUID assetId = UUID.randomUUID();
        String storageKey = mediaType + "/" + assetId + extension;
        Path targetPath = uploadRoot.resolve(storageKey).normalize();
        if (!targetPath.startsWith(uploadRoot)) {
            throw new IllegalArgumentException("Invalid storage path");
        }
        Files.createDirectories(targetPath.getParent());
        Files.write(targetPath, bytes);

        MediaAsset saved;
        try {
            saved = mediaAssetRepository.saveAndFlush(MediaAsset.builder()
                    .id(assetId)
                    .ownerUserId(userId)
                    .companyId(TYPE_USER_AVATAR.equals(mediaType) ? null : companyId)
                    .mediaType(mediaType)
                    .storageKey(storageKey)
                    .publicUrl("/api/v1/media/" + assetId)
                    .mimeType(detectedMime)
                    .fileSizeBytes((long) bytes.length)
                    .createdAt(Instant.now())
                    .build());
        } catch (RuntimeException ex) {
            try {
                Files.deleteIfExists(targetPath);
            } catch (IOException cleanupEx) {
                log.warn("Failed to cleanup orphan media file {}: {}", storageKey, cleanupEx.getMessage());
            }
            throw ex;
        }

        log.info("Uploaded media asset {} [type={}, owner={}]", saved.getId(), mediaType, userId);
        return MediaUploadResponse.from(saved);
    }

    @Transactional
    public void softDeleteMedia(UUID mediaId) {
        if (mediaId == null) {
            return;
        }
        mediaAssetRepository.findByIdAndDeletedAtIsNull(mediaId).ifPresent(asset -> {
            asset.setDeletedAt(Instant.now());
            mediaAssetRepository.saveAndFlush(asset);
        });
    }

    @Transactional(readOnly = true)
    public MediaAsset resolveOwnedUserAvatar(UUID userId, UUID mediaId) {
        MediaAsset asset = mediaAssetRepository.findByIdAndDeletedAtIsNull(mediaId)
                .orElseThrow(() -> new NoSuchElementException("Media asset not found: " + mediaId));
        if (!TYPE_USER_AVATAR.equalsIgnoreCase(asset.getMediaType())) {
            throw new IllegalArgumentException("Media asset type mismatch: expected user_avatar");
        }
        if (!userId.equals(asset.getOwnerUserId())) {
            log.warn("Media ownership violation: user {} attempted to bind avatar media {}", userId, mediaId);
            throw new AccessDeniedException("Access is denied: You do not own this media asset");
        }
        return asset;
    }

    @Transactional(readOnly = true)
    public MediaAsset resolveOwnedCompanyMedia(UUID userId, UUID companyId, UUID mediaId, String expectedType) {
        MediaAsset asset = mediaAssetRepository.findByIdAndDeletedAtIsNull(mediaId)
                .orElseThrow(() -> new NoSuchElementException("Media asset not found: " + mediaId));
        if (!expectedType.equalsIgnoreCase(asset.getMediaType())) {
            throw new IllegalArgumentException("Media asset type mismatch: expected " + expectedType);
        }
        boolean companyMatches = companyId != null && companyId.equals(asset.getCompanyId());
        boolean ownerOrManager = resourceOwnershipService.canEmployerManageCompany(userId, companyId)
                && (userId.equals(asset.getOwnerUserId()) || companyMatches);
        if (!companyMatches || !ownerOrManager) {
            log.warn("Company media ownership violation: user {} attempted to bind media {} to company {}",
                    userId, mediaId, companyId);
            throw new AccessDeniedException("Access is denied: You do not have permission to bind this media asset");
        }
        return asset;
    }

    @Transactional(readOnly = true)
    public LoadedMedia loadMediaContent(UUID mediaId) {
        MediaAsset asset = mediaAssetRepository.findByIdAndDeletedAtIsNull(mediaId)
                .orElseThrow(() -> new NoSuchElementException("Media asset not found: " + mediaId));
        Path targetPath = uploadRoot.resolve(asset.getStorageKey()).normalize();
        if (!targetPath.startsWith(uploadRoot) || !Files.exists(targetPath)) {
            throw new NoSuchElementException("Media file not found on storage");
        }
        return new LoadedMedia(asset, new PathResource(targetPath));
    }

    private String detectSafeImageMime(byte[] bytes) {
        if (bytes.length >= 8
                && (bytes[0] & 0xFF) == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47
                && bytes[4] == 0x0D && bytes[5] == 0x0A && bytes[6] == 0x1A && bytes[7] == 0x0A) {
            return "image/png";
        }
        if (bytes.length >= 3
                && (bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8 && (bytes[2] & 0xFF) == 0xFF) {
            return "image/jpeg";
        }
        if (bytes.length >= 12
                && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
                && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P') {
            return "image/webp";
        }
        throw new IllegalArgumentException("Unsupported image format. Allowed: PNG, JPEG, WEBP");
    }

    private String extensionForMime(String mime) {
        return switch (mime) {
            case "image/png" -> ".png";
            case "image/jpeg" -> ".jpg";
            case "image/webp" -> ".webp";
            default -> ".bin";
        };
    }

    public record LoadedMedia(MediaAsset asset, Resource resource) {
    }
}
