package com.matchajob.auth.exception;

import org.springframework.http.HttpStatus;

public class GoogleAuthException extends AuthException {

    public GoogleAuthException(String message) {
        super(HttpStatus.UNAUTHORIZED, "GOOGLE_AUTH_FAILED", "Google Authentication Failed", message);
    }
}
