package com.matchajob.media;

import org.springframework.http.HttpStatus;

public class MediaException extends RuntimeException {
    private final HttpStatus status;
    public MediaException(HttpStatus status, String detail) { super(detail); this.status = status; }
    public HttpStatus status() { return status; }
}
