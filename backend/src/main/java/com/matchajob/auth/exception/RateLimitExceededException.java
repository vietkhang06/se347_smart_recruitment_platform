package com.matchajob.auth.exception;

import lombok.Getter;
import org.springframework.http.HttpStatus;

@Getter
public class RateLimitExceededException extends AuthException {

    private final long retryAfterSeconds;

    public RateLimitExceededException(String message, long retryAfterSeconds) {
        super(HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED", "Too Many Requests", message);
        this.retryAfterSeconds = Math.max(1L, retryAfterSeconds);
    }
}
