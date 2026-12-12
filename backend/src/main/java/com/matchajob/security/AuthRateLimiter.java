package com.matchajob.security;

import com.matchajob.auth.exception.RateLimitExceededException;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Thread-safe in-memory sliding-window rate limiter for auth endpoints
 * (OTP verify/resend, forgot/reset/change password).
 */
@Component
public class AuthRateLimiter {

    private final ConcurrentHashMap<String, Deque<Instant>> buckets = new ConcurrentHashMap<>();

    public void checkAndConsume(String bucketKey, int maxRequests, Duration window) {
        Instant now = Instant.now();
        Instant cutoff = now.minus(window);
        Deque<Instant> timestamps = buckets.computeIfAbsent(bucketKey, k -> new ArrayDeque<>());

        synchronized (timestamps) {
            while (!timestamps.isEmpty() && timestamps.peekFirst().isBefore(cutoff)) {
                timestamps.pollFirst();
            }
            if (timestamps.size() >= maxRequests) {
                Instant oldest = timestamps.peekFirst();
                long retryAfter = oldest != null
                        ? Math.max(1L, Duration.between(now, oldest.plus(window)).getSeconds() + 1L)
                        : window.getSeconds();
                throw new RateLimitExceededException(
                        "Quá nhiều yêu cầu. Vui lòng thử lại sau " + retryAfter + " giây.",
                        retryAfter
                );
            }
            timestamps.addLast(now);
        }
    }

    public void reset() {
        buckets.clear();
    }
}
