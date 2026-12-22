package com.matchajob.media.service;

import com.matchajob.media.dto.MediaUploadResponse;
import com.matchajob.media.MediaException;
import com.matchajob.media.model.MediaAsset;
import com.matchajob.media.repository.MediaAssetRepository;
import com.matchajob.security.ResourceOwnershipService;
import com.matchajob.user.model.User;
import com.matchajob.user.repository.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.PathResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Instant;
import java.util.Locale;
import java.util.NoSuchElementException;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

@Slf4j
@Service("mediaAssetService")
public class MediaService {

    public static final String TYPE_USER_AVATAR = "user_avatar";
    public static final String TYPE_COMPANY_LOGO = "company_logo";
    public static final String TYPE_COMPANY_COVER = "company_cover";

    private static final long MAX_IMAGE_BYTES = 5L * 1024L * 1024L;
    private static final Set<String> ALLOWED_TYPES = Set.of(TYPE_USER_AVATAR, TYPE_COMPANY_LOGO, TYPE_COMPANY_COVER);
    private static final Pattern MANAGED_IMAGE_PATH = Pattern.compile(
            "(?:.*/)?api/v1/media/([0-9a-fA-F-]{36})(/content)?/?");

    private final MediaAssetRepository mediaAssetRepository;
    private final UserRepository userRepository;
    private final ResourceOwnershipService resourceOwnershipService;
    private final com.matchajob.media.MediaService mediaObjects;
    private final JdbcTemplate jdbc;
    private final Path uploadRoot;

    public MediaService(
            MediaAssetRepository mediaAssetRepository,
            UserRepository userRepository,
            ResourceOwnershipService resourceOwnershipService,
            com.matchajob.media.MediaService mediaObjects,
            JdbcTemplate jdbc,
            @Value("${matchajob.media.upload-dir:target/uploads/media}") String uploadDir
    ) {
        this.mediaAssetRepository = mediaAssetRepository;
        this.userRepository = userRepository;
        this.resourceOwnershipService = resourceOwnershipService;
        this.mediaObjects = mediaObjects;
        this.jdbc = jdbc;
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
    public boolean deleteIfAssetExists(UUID mediaId, UUID userId) {
        MediaAsset asset = mediaAssetRepository.findForUpdateById(mediaId).orElse(null);
        if (asset == null) return false;
        if (asset.getDeletedAt() != null) throw new MediaException(HttpStatus.NOT_FOUND, "Media asset was not found");
        if (!userId.equals(asset.getOwnerUserId())) {
            throw new MediaException(HttpStatus.FORBIDDEN, "Media belongs to another account");
        }
        com.matchajob.media.MediaService.requireUnreferenced(jdbc, mediaId, asset.getPublicUrl());
        asset.setDeletedAt(Instant.now());
        return true;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public ImageBinding resolveBinding(UUID userId, UUID companyId, String type, UUID assetId, String url) {
        UUID id = assetId;
        if (id == null && url != null) {
            String path = URI.create(url).normalize().getPath();
            var match = MANAGED_IMAGE_PATH.matcher(path == null ? "" : path);
            if (!match.matches()) return new ImageBinding(null, url);
            id = UUID.fromString(match.group(1));
            if (match.group(2) != null) {
                String purpose = TYPE_USER_AVATAR.equals(type) ? "avatar" : type;
                return new ImageBinding(null, mediaObjects.resolveOwnedBinding(id, userId, purpose).url());
            }
        }
        if (id == null) return new ImageBinding(null, null);

        MediaAsset asset = mediaAssetRepository.findForUpdateByIdAndDeletedAtIsNull(id)
                .orElseThrow(() -> new NoSuchElementException("Media asset not found"));
        if (!type.equalsIgnoreCase(asset.getMediaType())) {
            throw new IllegalArgumentException("Media asset type mismatch: expected " + type);
        }
        if (TYPE_USER_AVATAR.equals(type) && !userId.equals(asset.getOwnerUserId())) {
            throw new AccessDeniedException("Access is denied: You do not own this media asset");
        }
        if (!TYPE_USER_AVATAR.equals(type) && (companyId == null || !companyId.equals(asset.getCompanyId())
                || !resourceOwnershipService.canEmployerManageCompany(userId, companyId))) {
            throw new AccessDeniedException("Access is denied: You do not have permission to bind this media asset");
        }
        contentPath(asset);
        return new ImageBinding(asset.getId(), asset.getPublicUrl());
    }

    @Transactional(readOnly = true)
    public LoadedMedia loadMediaContent(UUID mediaId) {
        MediaAsset asset = mediaAssetRepository.findByIdAndDeletedAtIsNull(mediaId)
                .orElseThrow(() -> new NoSuchElementException("Media asset not found: " + mediaId));
        return new LoadedMedia(asset, new PathResource(contentPath(asset)));
    }

    private Path contentPath(MediaAsset asset) {
        Path targetPath = uploadRoot.resolve(asset.getStorageKey()).normalize();
        if (!targetPath.startsWith(uploadRoot) || !Files.isRegularFile(targetPath)) {
            throw new NoSuchElementException("Media file not found on storage");
        }
        return targetPath;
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

    public record ImageBinding(UUID assetId, String url) {
    }
}
