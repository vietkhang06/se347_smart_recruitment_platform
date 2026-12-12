package com.matchajob.auth.exception;

import org.springframework.http.HttpStatus;

public class ResetTokenExpiredException extends AuthException {
    public ResetTokenExpiredException(String message) {
        super(HttpStatus.GONE, "RESET_TOKEN_EXPIRED", "Reset Token Expired", message);
    }
}
