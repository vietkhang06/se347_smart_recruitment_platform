package com.matchajob.auth.exception;

import org.springframework.http.HttpStatus;

public class ResetTokenInvalidException extends AuthException {
    public ResetTokenInvalidException(String message) {
        super(HttpStatus.GONE, "RESET_TOKEN_INVALID", "Invalid Reset Token", message);
    }
}
