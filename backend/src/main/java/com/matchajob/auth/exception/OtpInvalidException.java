package com.matchajob.auth.exception;

import org.springframework.http.HttpStatus;

public class OtpInvalidException extends AuthException {

    public OtpInvalidException(String message) {
        super(HttpStatus.BAD_REQUEST, "OTP_INVALID", "Invalid OTP", message);
    }
}
