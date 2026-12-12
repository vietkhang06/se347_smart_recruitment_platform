package com.matchajob.auth.exception;

import org.springframework.http.HttpStatus;

public class OtpAlreadyUsedException extends AuthException {

    public OtpAlreadyUsedException(String message) {
        super(HttpStatus.CONFLICT, "OTP_ALREADY_USED", "OTP Already Used", message);
    }
}
