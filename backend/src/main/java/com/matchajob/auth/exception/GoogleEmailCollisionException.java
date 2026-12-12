package com.matchajob.auth.exception;

import org.springframework.http.HttpStatus;

public class GoogleEmailCollisionException extends AuthException {

    public GoogleEmailCollisionException(String message) {
        super(HttpStatus.CONFLICT, "GOOGLE_EMAIL_COLLISION", "Account Linking Conflict", message);
    }
}
