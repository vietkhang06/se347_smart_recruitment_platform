package com.matchajob.security;

import com.matchajob.auth.exception.RateLimitExceededException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import java.time.Duration;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class AuthRateLimiterTest {

    @Test
    @DisplayName("1. Enforces hard cap at maxBuckets by evicting 1-hit entries while protecting multi-hit buckets")
    void checkAndConsume_enforcesMaxBucketsAndProtectsActiveBuckets() {
        AuthRateLimiter limiter = new AuthRateLimiter(3, Set.of());

        // Saturate key-hot (2 hits, max 2)
        limiter.checkAndConsume("key-hot", 2, Duration.ofMinutes(5));
        limiter.checkAndConsume("key-hot", 2, Duration.ofMinutes(5));

        // Add 2 single-hit entries to reach maxBuckets = 3
        limiter.checkAndConsume("key-1", 5, Duration.ofMinutes(5));
        limiter.checkAndConsume("key-2", 5, Duration.ofMinutes(5));
        assertThat(limiter.bucketCount()).isEqualTo(3);

        // New key-3 evicts oldest 1-hit entry (key-1), never exceeding maxBuckets=3, and keeps key-hot blocked
        limiter.checkAndConsume("key-3", 5, Duration.ofMinutes(5));
        assertThat(limiter.bucketCount()).isLessThanOrEqualTo(3);

        assertThatThrownBy(() -> limiter.checkAndConsume("key-hot", 2, Duration.ofMinutes(5)))
                .isInstanceOf(RateLimitExceededException.class);
    }

    @Test
    @DisplayName("2. Fails closed when all maxBuckets slots hold multi-hit active buckets")
    void checkAndConsume_failsClosedWhenAllBucketsAreMultiHit() {
        AuthRateLimiter limiter = new AuthRateLimiter(2, Set.of());

        limiter.checkAndConsume("a", 5, Duration.ofMinutes(5));
        limiter.checkAndConsume("a", 5, Duration.ofMinutes(5));
        limiter.checkAndConsume("b", 5, Duration.ofMinutes(5));
        limiter.checkAndConsume("b", 5, Duration.ofMinutes(5));
        assertThat(limiter.bucketCount()).isEqualTo(2);

        assertThatThrownBy(() -> limiter.checkAndConsume("c", 5, Duration.ofMinutes(5)))
                .isInstanceOf(RateLimitExceededException.class);
        assertThat(limiter.bucketCount()).isEqualTo(2);
    }

    @Test
    @DisplayName("3. Ignores X-Forwarded-For unless remoteAddr is a configured trusted proxy")
    void extractClientIp_ignoresSpoofedForwardedForFromUntrustedRemote() {
        AuthRateLimiter noTrusted = new AuthRateLimiter(100, Set.of());
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("198.51.100.10");
        req.addHeader("X-Forwarded-For", "203.0.113.99");

        assertThat(noTrusted.extractClientIp(req)).isEqualTo("198.51.100.10");

        AuthRateLimiter withTrusted = new AuthRateLimiter("127.0.0.1, 10.0.0.5");
        assertThat(withTrusted.extractClientIp(req)).isEqualTo("198.51.100.10");
    }

    @Test
    @DisplayName("4. Extracts rightmost untrusted IP from X-Forwarded-For when remoteAddr is a trusted proxy")
    void extractClientIp_usesRightmostUntrustedIpForTrustedProxy() {
        AuthRateLimiter limiter = new AuthRateLimiter("10.0.0.5, 172.16.0.2");
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("10.0.0.5");
        req.addHeader("X-Forwarded-For", "1.1.1.1, 203.0.113.42, 172.16.0.2");

        assertThat(limiter.extractClientIp(req)).isEqualTo("203.0.113.42");
    }
}
