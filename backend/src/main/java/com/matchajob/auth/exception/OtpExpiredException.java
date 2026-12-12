package com.matchajob.auth.exception;

import org.springframework.http.HttpStatus;

public class OtpExpiredException extends AuthException {

    public OtpExpiredException(String message) {
        super(HttpStatus.GONE, "OTP_EXPIRED", "OTP Expired", message);
    }
}
