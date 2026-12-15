package com.matchajob.media;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.unit.DataSize;
import javax.imageio.ImageIO;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class MediaValidationTest {
    @TempDir Path directory;
    final UUID owner=UUID.randomUUID();
    final JdbcTemplate jdbc=mock(JdbcTemplate.class);
    MediaService service() throws Exception {
        when(jdbc.queryForObject(anyString(),eq(String.class),eq(owner))).thenReturn("candidate");
        when(jdbc.queryForList(anyString(),eq(String.class),eq(owner))).thenReturn(List.of("candidate"));
        return new MediaService(jdbc,mock(TransactionTemplate.class),directory.toString(),DataSize.ofMegabytes(5),4_000_000);
    }
    MockMultipartFile image(String name) throws Exception {
        return new MockMultipartFile("file",name,"image/png",getClass().getResourceAsStream("/media/gk.png").readAllBytes());
    }
    @Test void rejectsBareExtensionAndDotfileBeforeWritingBytes() throws Exception {
        var service=service();
        for(String name:List.of("png",".png","image."))
            assertThatThrownBy(()->service.upload(owner,"avatar",image(name))).isInstanceOf(MediaException.class)
                    .hasMessage("Invalid media filename");
        try(var files=java.nio.file.Files.list(directory)) { assertThat(files.count()).isZero(); }
    }
    @Test void rejectsSoftDeletedAccountWithoutLeakingDatabaseError() throws Exception {
        var service=service();
        when(jdbc.queryForObject(anyString(),eq(String.class),eq(owner))).thenThrow(new EmptyResultDataAccessException(1));
        when(jdbc.queryForList(anyString(),eq(String.class),eq(owner))).thenReturn(List.of());
        assertThatThrownBy(()->service.upload(owner,"avatar",image("image.png")))
                .isInstanceOfSatisfying(MediaException.class,e->assertThat(e.status()).isEqualTo(HttpStatus.FORBIDDEN));
    }
    @Test void uncheckedDecoderFailureIsABadRequestWithRedactedDetail() throws Exception {
        var service=service();
        try(var imageIO=mockStatic(ImageIO.class)) {
            imageIO.when(()->ImageIO.createImageInputStream(any())).thenThrow(new IllegalArgumentException("private decoder detail"));
            assertThatThrownBy(()->service.upload(owner,"avatar",image("image.png")))
                    .isInstanceOfSatisfying(MediaException.class,e->assertThat(e.status()).isEqualTo(HttpStatus.BAD_REQUEST))
                    .hasMessage("Invalid or truncated image");
        }
    }
}
