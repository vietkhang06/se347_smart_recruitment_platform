package com.matchajob.auth.exception;

import org.springframework.http.HttpStatus;

public class SamePasswordException extends AuthException {
    public SamePasswordException(String message) {
        super(HttpStatus.BAD_REQUEST, "SAME_PASSWORD", "Same Password", message);
    }
}
