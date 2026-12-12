package com.matchajob.auth.exception;

import org.springframework.http.HttpStatus;

public class InvalidCurrentPasswordException extends AuthException {
    public InvalidCurrentPasswordException(String message) {
        super(HttpStatus.BAD_REQUEST, "INVALID_CURRENT_PASSWORD", "Invalid Current Password", message);
    }
}
