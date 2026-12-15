package com.matchajob.media;

import com.matchajob.MatchaJobApplication;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.ActiveProfiles;
import java.nio.file.*;
import java.util.*;
import static org.assertj.core.api.Assertions.*;

@SpringBootTest(classes=MatchaJobApplication.class,properties="matchajob.media.directory=target/gk-media-it")
@ActiveProfiles("test")
class MediaStorageIT {
    @Autowired MediaService service;
    @Autowired JdbcTemplate jdbc;
    final List<UUID> users=new ArrayList<>();
    final List<MediaService.MediaObject> objects=new ArrayList<>();

    UUID user(String role) {
        UUID id=UUID.randomUUID(); users.add(id);
        jdbc.update("INSERT INTO users(id,email,password_hash,full_name,role,status,is_verified) VALUES (?,?,?,'GK Test',?,'active',true)",id,id+"@example.test","test-only",role);
        return id;
    }
    MockMultipartFile image(String extension) throws Exception {
        return new MockMultipartFile("file","image."+extension,"image/"+(extension.equals("jpg")?"jpeg":extension),getClass().getResourceAsStream("/media/gk."+extension).readAllBytes());
    }
    @AfterEach void cleanup() throws Exception {
        for(var object:objects) Files.deleteIfExists(Path.of("target/gk-media-it").resolve(object.objectKey()));
        for(UUID id:users) { jdbc.update("DELETE FROM media_objects WHERE owner_id=?",id); jdbc.update("DELETE FROM users WHERE id=?",id); }
    }
    @Test void storesDecodableJpgPngWebpWithExactBytesAndMetadata() throws Exception {
        UUID owner=user("candidate");
        for(String extension:List.of("jpg","png","webp")) {
            var file=image(extension); var object=service.upload(owner,"avatar",file); objects.add(object);
            assertThat(service.content(object.id()).getInputStream().readAllBytes()).isEqualTo(file.getBytes());
            assertThat(service.metadata(object.id(),owner).sizeBytes()).isEqualTo(file.getSize());
            assertThat(object.sha256()).hasSize(64);
            assertThat(object.response()).doesNotContainKey("objectKey");
        }
    }
    @Test void rejectsForeignMetadataAndDeleteAndCompanyPurposeForCandidate() throws Exception {
        UUID owner=user("candidate"), foreign=user("candidate");
        var object=service.upload(owner,"avatar",image("png")); objects.add(object);
        assertThatThrownBy(()->service.metadata(object.id(),foreign)).isInstanceOf(MediaException.class);
        assertThatThrownBy(()->service.delete(object.id(),foreign)).isInstanceOf(MediaException.class);
        assertThatThrownBy(()->service.upload(owner,"company_logo",image("png"))).isInstanceOf(MediaException.class);
        assertThat(service.content(object.id()).exists()).isTrue();
    }
    @Test void employerCanUploadCompanyImages() throws Exception {
        UUID owner=user("employer");
        for(String purpose:List.of("company_logo","company_cover")) {
            var object=service.upload(owner,purpose,image("webp"));objects.add(object);
            assertThat(object.purpose()).isEqualTo(purpose);
        }
    }
    @Test void referencedImageCannotBeDeletedAndClearedImageCanBeTombstoned() throws Exception {
        UUID owner=user("candidate");
        var object=service.upload(owner,"avatar",image("png"));objects.add(object);
        jdbc.update("UPDATE users SET avatar_url=? WHERE id=?",object.url(),owner);
        assertThatThrownBy(()->service.delete(object.id(),owner)).isInstanceOf(MediaException.class);
        jdbc.update("UPDATE users SET avatar_url=NULL WHERE id=?",owner);
        service.delete(object.id(),owner);
        assertThatThrownBy(()->service.content(object.id())).isInstanceOf(MediaException.class);
        assertThat(Files.exists(Path.of("target/gk-media-it").resolve(object.objectKey()))).isTrue();
    }
    @Test void rejectsFakeMimeSvgOversizeTraversalAndTruncatedImagesWithoutMetadata() throws Exception {
        UUID owner=user("candidate");
        var png=image("png");
        for(var file:List.of(new MockMultipartFile("file","image.jpg","image/jpeg",png.getBytes()),
                new MockMultipartFile("file","image.svg","image/svg+xml","<svg/>".getBytes()),
                new MockMultipartFile("file","../image.png","image/png",png.getBytes()),
                new MockMultipartFile("file","image.png","image/png",Arrays.copyOf(png.getBytes(),20)),
                new MockMultipartFile("file","big.png","image/png",new byte[5*1024*1024+1]))) {
            assertThatThrownBy(()->service.upload(owner,"avatar",file)).isInstanceOf(MediaException.class);
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM media_objects WHERE owner_id=?",Integer.class,owner)).isZero();
    }
    @Test void persistenceFailureCleansFileAndNeverModifiesPreviousImage() throws Exception {
        UUID owner=user("candidate");
        var previous=service.upload(owner,"avatar",image("png"));objects.add(previous);
        try {
            jdbc.execute("ALTER TABLE media_objects ADD CONSTRAINT gk_fail_insert CHECK (purpose <> 'company_cover')");
            UUID employer=user("employer");
            assertThatThrownBy(()->service.upload(employer,"company_cover",image("png"))).isInstanceOf(RuntimeException.class);
            Path path=Path.of("target/gk-media-it").resolve(employer.toString());
            try(var files=Files.list(path)) { assertThat(files.count()).isZero(); }
            assertThat(service.content(previous.id()).getInputStream().readAllBytes()).isEqualTo(image("png").getBytes());
        } finally { jdbc.execute("ALTER TABLE media_objects DROP CONSTRAINT IF EXISTS gk_fail_insert"); }
    }
    @Test void rejectsOversizeDimensionsBeforeDecodingPixels() throws Exception {
        UUID owner=user("candidate");
        var bytes=new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(8193,1,java.awt.image.BufferedImage.TYPE_INT_RGB),"png",bytes);
        assertThatThrownBy(()->service.upload(owner,"avatar",new MockMultipartFile("file","wide.png","image/png",bytes.toByteArray())))
                .isInstanceOf(MediaException.class).hasMessage("Image dimensions exceed the media limit");
    }
    @Test void defaultPixelBudgetRejectsCompressedImagesAboveFourMegapixels() throws Exception {
        UUID owner=user("candidate");
        var bytes=new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(2001,2000,java.awt.image.BufferedImage.TYPE_BYTE_BINARY),"png",bytes);
        assertThatThrownBy(()->service.upload(owner,"avatar",new MockMultipartFile("file","compressed.png","image/png",bytes.toByteArray())))
                .isInstanceOf(MediaException.class).hasMessage("Image dimensions exceed the media limit");
    }
}
