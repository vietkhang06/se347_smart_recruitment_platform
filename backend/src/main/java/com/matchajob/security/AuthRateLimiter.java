package com.matchajob.security;

import com.matchajob.auth.exception.RateLimitExceededException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Collections;
import java.util.Deque;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Pattern;

/**
 * Thread-safe bounded sliding-window rate limiter for auth endpoints
 * (OTP verify/resend, forgot/reset/change password, Google OIDC, media upload).
 */
@Component
public class AuthRateLimiter {

    private static final int DEFAULT_MAX_BUCKETS = 10_000;
    private static final int CLEANUP_INTERVAL = 256;
    private static final Pattern SAFE_IP_TOKEN = Pattern.compile("^[0-9a-fA-F:.%\\-]{1,64}$");

    private final int maxBuckets;
    private final Set<String> trustedProxies;
    private final ConcurrentHashMap<String, BucketEntry> buckets = new ConcurrentHashMap<>();
    private final Object evictionLock = new Object();
    private final AtomicInteger opCounter = new AtomicInteger(0);

    public AuthRateLimiter() {
        this(DEFAULT_MAX_BUCKETS, Set.of());
    }

    @Autowired
    public AuthRateLimiter(@Value("${app.security.trusted-proxies:}") String trustedProxiesConfig) {
        this(DEFAULT_MAX_BUCKETS, parseTrustedProxies(trustedProxiesConfig));
    }

    AuthRateLimiter(int maxBuckets, Set<String> trustedProxies) {
        if (maxBuckets < 1) {
            throw new IllegalArgumentException("maxBuckets must be >= 1");
        }
        this.maxBuckets = maxBuckets;
        this.trustedProxies = trustedProxies == null ? Set.of() : Set.copyOf(trustedProxies);
    }

    public void checkAndConsume(String bucketKey, int maxRequests, Duration window) {
        Instant now = Instant.now();
        Instant cutoff = now.minus(window);
        if (opCounter.incrementAndGet() % CLEANUP_INTERVAL == 0 || buckets.size() >= maxBuckets) {
            evictExpired(now);
        }

        while (true) {
            BucketEntry entry = getOrCreateBoundedEntry(bucketKey, window, now);
            synchronized (entry) {
                if (buckets.get(bucketKey) != entry) {
                    continue;
                }
                entry.window = window;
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
                return;
            }
        }
    }

    private BucketEntry getOrCreateBoundedEntry(String bucketKey, Duration window, Instant now) {
        BucketEntry existing = buckets.get(bucketKey);
        if (existing != null) {
            return existing;
        }
        synchronized (evictionLock) {
            existing = buckets.get(bucketKey);
            if (existing != null) {
                return existing;
            }
            if (buckets.size() >= maxBuckets) {
                evictExpired(now);
                while (buckets.size() >= maxBuckets) {
                    if (!evictOldestLowHitBucket()) {
                        throw new RateLimitExceededException(
                                "Quá nhiều yêu cầu. Vui lòng thử lại sau 60 giây.",
                                60L
                        );
                    }
                }
            }
            BucketEntry created = new BucketEntry(window, now);
            BucketEntry raced = buckets.putIfAbsent(bucketKey, created);
            return raced != null ? raced : created;
        }
    }

    private boolean evictOldestLowHitBucket() {
        String oldestKey = null;
        BucketEntry oldestEntry = null;
        Instant oldestAccess = null;

        for (Map.Entry<String, BucketEntry> mapEntry : buckets.entrySet()) {
            BucketEntry candidate = mapEntry.getValue();
            synchronized (candidate) {
                if (candidate.timestamps.size() <= 1
                        && (oldestAccess == null || candidate.lastAccess.isBefore(oldestAccess))) {
                    oldestAccess = candidate.lastAccess;
                    oldestKey = mapEntry.getKey();
                    oldestEntry = candidate;
                }
            }
        }
        if (oldestKey != null) {
            return buckets.remove(oldestKey, oldestEntry);
        }
        return false;
    }

    public String extractClientIp(HttpServletRequest request) {
        return resolveClientIp(request, this.trustedProxies);
    }

    public static String resolveClientIp(HttpServletRequest request) {
        return resolveClientIp(request, Set.of());
    }

    public static String resolveClientIp(HttpServletRequest request, Set<String> trustedProxies) {
        if (request == null) {
            return "unknown";
        }
        String remoteAddr = normalizeIpToken(request.getRemoteAddr());
        if (remoteAddr == null) {
            return "unknown";
        }
        if (trustedProxies == null || trustedProxies.isEmpty() || !trustedProxies.contains(remoteAddr)) {
            return remoteAddr;
        }
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            String[] parts = forwarded.split(",");
            for (int i = parts.length - 1; i >= 0; i--) {
                String candidate = normalizeIpToken(parts[i]);
                if (candidate != null && !trustedProxies.contains(candidate)) {
                    return candidate;
                }
            }
        }
        return remoteAddr;
    }

    public int bucketCount() {
        return buckets.size();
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

    private static Set<String> parseTrustedProxies(String raw) {
        if (raw == null || raw.isBlank()) {
            return Set.of();
        }
        Set<String> parsed = new HashSet<>();
        for (String token : raw.split(",")) {
            String normalized = normalizeIpToken(token);
            if (normalized != null) {
                parsed.add(normalized);
            }
        }
        return Collections.unmodifiableSet(parsed);
    }

    private static String normalizeIpToken(String raw) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty() || !SAFE_IP_TOKEN.matcher(trimmed).matches()) {
            return null;
        }
        return trimmed;
    }

    private static final class BucketEntry {
        final Deque<Instant> timestamps = new ArrayDeque<>();
        volatile Duration window;
        volatile Instant lastAccess;

        BucketEntry(Duration window, Instant now) {
            this.window = window;
            this.lastAccess = now;
        }
    }
}
