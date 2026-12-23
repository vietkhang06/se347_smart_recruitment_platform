package com.matchajob.media;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpStatus;
import java.time.Instant;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class MediaControllerTest {
    @Test void publicContentReusesValidatedMetadataWithoutASecondLookup() throws Exception {
        var service=mock(MediaService.class);
        var id=UUID.randomUUID();
        var object=new MediaService.MediaObject(id,UUID.randomUUID(),"avatar","test.png","image/png",3,"hash",1,1,Instant.now());
        var resource=new ByteArrayResource(new byte[]{1,2,3});
        when(service.find(id,false)).thenReturn(object);
        when(service.content(object)).thenReturn(resource);
        var response=new MediaController(service, null).content(id);
        assertThat(response.getBody()).isSameAs(resource);
        assertThat(response.getHeaders().getContentLength()).isEqualTo(3);
        assertThat(response.getHeaders().getFirst("X-Content-Type-Options")).isEqualTo("nosniff");
        verify(service).find(id,false);verify(service).content(object);verifyNoMoreInteractions(service);
    }
    @Test void mediaErrorsIncludeStableProblemDetails() {
        var response=new MediaController(mock(MediaService.class), null).error(new MediaException(HttpStatus.BAD_REQUEST,"Invalid image"));
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(response.getBody().getType().toString()).isEqualTo("https://matchajob.com/errors/media-error");
        assertThat(response.getBody().getProperties()).containsEntry("code","MEDIA_BAD_REQUEST").containsKey("timestamp");
    }
}
