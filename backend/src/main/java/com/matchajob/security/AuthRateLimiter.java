package com.matchajob.security;

import com.matchajob.auth.exception.RateLimitExceededException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Thread-safe bounded sliding-window rate limiter for auth endpoints
 * (OTP verify/resend, forgot/reset/change password, Google OIDC, media upload).
 */
@Component
public class AuthRateLimiter {

    private static final int MAX_BUCKETS = 10_000;
    private static final int CLEANUP_INTERVAL = 256;

    private final ConcurrentHashMap<String, BucketEntry> buckets = new ConcurrentHashMap<>();
    private final AtomicInteger opCounter = new AtomicInteger(0);

    public void checkAndConsume(String bucketKey, int maxRequests, Duration window) {
        Instant now = Instant.now();
        Instant cutoff = now.minus(window);
        if (opCounter.incrementAndGet() % CLEANUP_INTERVAL == 0 || buckets.size() >= MAX_BUCKETS) {
            evictExpired(now);
        }

        BucketEntry entry = buckets.compute(bucketKey, (k, existing) -> {
            if (existing == null) {
                return new BucketEntry(window);
            }
            existing.window = window;
            return existing;
        });

        synchronized (entry) {
            while (!entry.timestamps.isEmpty() && entry.timestamps.peekFirst().isBefore(cutoff)) {
                entry.timestamps.pollFirst();
            }
            if (entry.timestamps.size() >= maxRequests) {
                Instant oldest = entry.timestamps.peekFirst();
                long retryAfter = oldest != null
                        ? Math.max(1L, Duration.between(now, oldest.plus(window)).getSeconds() + 1L)
                        : window.getSeconds();
                throw new RateLimitExceededException(
                        "Quá nhiều yêu cầu. Vui lòng thử lại sau " + retryAfter + " giây.",
                        retryAfter
                );
            }
            entry.timestamps.addLast(now);
            entry.lastAccess = now;
        }
    }

    public static String resolveClientIp(HttpServletRequest request) {
        if (request == null) {
            return "unknown";
        }
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            String first = forwarded.split(",")[0].trim();
            if (!first.isEmpty()) {
                return first;
            }
        }
        String remoteAddr = request.getRemoteAddr();
        return (remoteAddr != null && !remoteAddr.isBlank()) ? remoteAddr.trim() : "unknown";
    }

    public void reset() {
        buckets.clear();
    }

    private void evictExpired(Instant now) {
        Iterator<Map.Entry<String, BucketEntry>> it = buckets.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, BucketEntry> mapEntry = it.next();
            BucketEntry entry = mapEntry.getValue();
            synchronized (entry) {
                Instant cutoff = now.minus(entry.window);
                while (!entry.timestamps.isEmpty() && entry.timestamps.peekFirst().isBefore(cutoff)) {
                    entry.timestamps.pollFirst();
                }
                if (entry.timestamps.isEmpty() && entry.lastAccess.plus(entry.window).isBefore(now)) {
                    it.remove();
                }
            }
        }
    }

    private static final class BucketEntry {
        final Deque<Instant> timestamps = new ArrayDeque<>();
        volatile Duration window;
        volatile Instant lastAccess = Instant.now();

        BucketEntry(Duration window) {
            this.window = window;
        }
    }
}
