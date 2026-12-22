package com.matchajob.media;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.unit.DataSize;
import org.springframework.web.multipart.MultipartFile;

import javax.imageio.ImageIO;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

@Service
public class MediaService {
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactions;
    private final Path directory;
    private final int maxBytes;
    private final long maxPixels;

    public MediaService(JdbcTemplate jdbc, TransactionTemplate transactions,
            @Value("${matchajob.media.directory:target/uploads/media}") String directory,
            @Value("${matchajob.media.max-file-size:5MB}") DataSize maxSize,
            @Value("${matchajob.media.max-pixels:4000000}") long maxPixels) throws IOException {
        this.jdbc = jdbc;
        this.transactions = transactions;
        this.directory = Files.createDirectories(Path.of(directory).toAbsolutePath().normalize()).toRealPath();
        this.maxBytes = Math.toIntExact(maxSize.toBytes());
        this.maxPixels = maxPixels;
        if (maxBytes <= 0 || maxPixels <= 0) throw new IllegalArgumentException("Invalid media limits");
    }

    public MediaObject upload(UUID owner, String purpose, MultipartFile file) throws IOException {
        if (!List.of("avatar", "company_logo", "company_cover").contains(purpose)) bad("Invalid media purpose");
        var roles = jdbc.queryForList("SELECT role FROM users WHERE id=? AND deleted_at IS NULL", String.class, owner);
        if (roles.isEmpty()) throw new MediaException(HttpStatus.FORBIDDEN, "Account is unavailable");
        String role = roles.get(0);
        if (!"avatar".equals(purpose) && !"employer".equals(role))
            throw new MediaException(HttpStatus.FORBIDDEN, "Company media requires an employer");
        String name = file.getOriginalFilename();
        if (name == null || name.length() > 255 || name.contains("/") || name.contains("\\") || name.contains("..") || name.chars().anyMatch(Character::isISOControl))
            bad("Invalid media filename");
        int dot = name.lastIndexOf('.');
        if (dot <= 0 || dot == name.length() - 1) bad("Invalid media filename");
        String extension = name.substring(dot + 1).toLowerCase(Locale.ROOT);
        String mime = Map.of("jpg", "image/jpeg", "jpeg", "image/jpeg", "png", "image/png", "webp", "image/webp").get(extension);
        if (mime == null || !mime.equalsIgnoreCase(file.getContentType())) bad("Only matching JPG, PNG or WebP content is accepted");
        if (file.getSize() > maxBytes) throw new MediaException(HttpStatus.PAYLOAD_TOO_LARGE, "Image exceeds media size limit");
        byte[] bytes;
        try (var input = file.getInputStream()) { bytes = input.readNBytes(maxBytes + 1); }
        if (bytes.length > maxBytes) throw new MediaException(HttpStatus.PAYLOAD_TOO_LARGE, "Image exceeds media size limit");
        if (bytes.length == 0) bad("Empty image");
        int width;
        int height;
        try (var input = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) { bad("Invalid image bytes"); }
            var reader = readers.next();
            try {
                reader.setInput(input);
                String format = reader.getFormatName().toLowerCase(Locale.ROOT);
                String actual = Map.of("jpeg", "image/jpeg", "jpg", "image/jpeg", "png", "image/png", "webp", "image/webp").get(format);
                if (!mime.equals(actual)) bad("Image bytes do not match MIME type");
                width = reader.getWidth(0);
                height = reader.getHeight(0);
                if (width <= 0 || height <= 0 || width > 8192 || height > 8192 || (long) width * height > maxPixels)
                    bad("Image dimensions exceed the media limit");
                if (reader.read(0) == null) bad("Image cannot be decoded");
            } finally { reader.dispose(); }
        } catch (MediaException e) { throw e; }
        catch (IOException | RuntimeException e) { throw new MediaException(HttpStatus.BAD_REQUEST, "Invalid or truncated image"); }
        UUID id = UUID.randomUUID();
        String key = owner + "/" + id + "." + extension;
        Path destination = resolve(key);
        Files.createDirectories(destination.getParent());
        // Resolve again after mkdir so a symlink cannot redirect the storage parent.
        destination = resolve(key);
        Path temporary = Files.createTempFile(destination.getParent(), ".upload-", ".tmp");
        try {
            Files.write(temporary, bytes);
            Files.move(temporary, destination, StandardCopyOption.ATOMIC_MOVE);
            final int imageWidth = width;
            final int imageHeight = height;
            final String sha256 = sha256(bytes);
            try {
                return transactions.execute(status -> {
                    jdbc.update("INSERT INTO media_objects(id,owner_id,purpose,object_key,mime_type,size_bytes,sha256_hash,width,height) VALUES (?,?,?,?,?,?,?,?,?)",
                            id, owner, purpose, key, mime, bytes.length, sha256, imageWidth, imageHeight);
                    return find(id, false);
                });
            } catch (RuntimeException e) { Files.deleteIfExists(destination); throw e; }
        } finally { Files.deleteIfExists(temporary); }
    }

    public MediaObject metadata(UUID id, UUID owner) {
        MediaObject object = find(id, false);
        requireOwner(object, owner);
        return object;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public MediaObject resolveOwnedBinding(UUID id, UUID owner, String purpose) {
        MediaObject object = find(id, true);
        requireOwner(object, owner);
        if (!object.purpose().equals(purpose)) bad("Media purpose mismatch: expected " + purpose);
        try {
            content(object);
        } catch (IOException e) {
            throw new MediaException(HttpStatus.NOT_FOUND, "Media content is unavailable");
        }
        return object;
    }

    public Resource content(UUID id) throws IOException {
        return content(find(id, false));
    }

    Resource content(MediaObject object) throws IOException {
        Path file = resolve(object.objectKey());
        if (!Files.isRegularFile(file)) throw new MediaException(HttpStatus.NOT_FOUND, "Media content is unavailable");
        return new FileSystemResource(file);
    }

    public MediaObject find(UUID id, boolean lock) {
        var rows = jdbc.query("SELECT * FROM media_objects WHERE id=? AND deleted_at IS NULL" + (lock ? " FOR UPDATE" : ""),
                (rs, row) -> new MediaObject(rs.getObject("id", UUID.class), rs.getObject("owner_id", UUID.class),
                        rs.getString("purpose"), rs.getString("object_key"), rs.getString("mime_type"), rs.getLong("size_bytes"),
                        rs.getString("sha256_hash"), rs.getInt("width"), rs.getInt("height"), rs.getTimestamp("created_at").toInstant()), id);
        if (rows.isEmpty()) throw new MediaException(HttpStatus.NOT_FOUND, "Media object was not found");
        return rows.get(0);
    }

    public void delete(UUID id, UUID owner) {
        transactions.executeWithoutResult(status -> {
            var owners = jdbc.query("SELECT owner_id, deleted_at IS NOT NULL AS deleted FROM media_objects WHERE id=? FOR UPDATE",
                    (rs, row) -> new DeletionTarget(rs.getObject("owner_id", UUID.class), rs.getBoolean("deleted")), id);
            if (owners.isEmpty()) throw new MediaException(HttpStatus.NOT_FOUND, "Media object was not found");
            DeletionTarget object = owners.get(0);
            if (!owner.equals(object.owner())) {
                throw new MediaException(object.deleted() ? HttpStatus.NOT_FOUND : HttpStatus.FORBIDDEN,
                        object.deleted() ? "Media object was not found" : "Media belongs to another account");
            }
            if (object.deleted()) return;
            requireUnreferenced(jdbc, null, "/api/v1/media/" + id + "/content");
            jdbc.update("UPDATE media_objects SET deleted_at=now() WHERE id=?", id);
        });
    }

    public static void requireUnreferenced(JdbcTemplate jdbc, UUID assetId, String url) {
        if (isReferenced(jdbc, assetId, url)) {
            throw new MediaException(HttpStatus.CONFLICT, "Media is still referenced; clear the profile/company binding first");
        }
    }

    public static boolean isReferenced(JdbcTemplate jdbc, UUID assetId, String url) {
        String path = "%" + url;
        Boolean referenced = jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM users WHERE avatar_media_id = ? OR split_part(split_part(avatar_url, '?', 1), '#', 1) ILIKE ?)
                    OR EXISTS (SELECT 1 FROM companies WHERE logo_media_id = ? OR cover_media_id = ?
                        OR split_part(split_part(logo_url, '?', 1), '#', 1) ILIKE ?
                        OR split_part(split_part(cover_image_url, '?', 1), '#', 1) ILIKE ?)
                """, Boolean.class, assetId, path, assetId, assetId, path, path);
        return Boolean.TRUE.equals(referenced);
    }

    private record DeletionTarget(UUID owner, boolean deleted) {}

    private void requireOwner(MediaObject object, UUID owner) {
        if (!object.ownerId().equals(owner)) throw new MediaException(HttpStatus.FORBIDDEN, "Media belongs to another account");
    }

    private Path resolve(String key) throws IOException {
        Path file = directory.resolve(key).normalize();
        if (!file.startsWith(directory) || Path.of(key).isAbsolute()) bad("Invalid media object key");
        Path existing = file;
        while (!Files.exists(existing, java.nio.file.LinkOption.NOFOLLOW_LINKS)) existing = existing.getParent();
        if (!existing.toRealPath().startsWith(directory)) bad("Invalid media storage path");
        return file;
    }

    private static void bad(String detail) { throw new MediaException(HttpStatus.BAD_REQUEST, detail); }
    private static String sha256(byte[] bytes) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    public record MediaObject(UUID id, UUID ownerId, String purpose, String objectKey, String mimeType,
                              long sizeBytes, String sha256, int width, int height, Instant createdAt) {
        public String url() { return "/api/v1/media/" + id + "/content"; }
        public Map<String, Object> response() {
            return Map.of("id", id, "ownerId", ownerId, "purpose", purpose, "mimeType", mimeType,
                    "sizeBytes", sizeBytes, "sha256", sha256, "width", width, "height", height,
                    "createdAt", createdAt, "url", url());
        }
    }
}
