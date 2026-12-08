package com.matchajob.common.time;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;

@DisplayName("VietnamDatePolicy Unit Tests")
class VietnamDatePolicyTest {

    @Test
    @DisplayName("Deadline equal to today (Vietnam 23:59:59+07:00) is still accepting applications")
    void deadlineTodayAt235959Vn_isNotExpired() {
        // 2026-12-08T16:59:59Z == 2026-12-08T23:59:59+07:00
        Clock clock = Clock.fixed(Instant.parse("2026-12-08T16:59:59Z"), ZoneOffset.UTC);
        LocalDate deadline = LocalDate.of(2026, 12, 8);

        assertThat(VietnamDatePolicy.todayVn(clock)).isEqualTo(LocalDate.of(2026, 12, 8));
        assertThat(VietnamDatePolicy.isExpired(deadline, clock)).isFalse();
        assertThat(VietnamDatePolicy.isAcceptingDeadline(deadline, clock)).isTrue();
    }

    @Test
    @DisplayName("Deadline equal to yesterday (Vietnam 00:00:00+07:00 next day) is expired")
    void deadlineYesterdayAt000000Vn_isExpired() {
        // 2026-12-08T17:00:00Z == 2026-12-09T00:00:00+07:00
        Clock clock = Clock.fixed(Instant.parse("2026-12-08T17:00:00Z"), ZoneOffset.UTC);
        LocalDate deadline = LocalDate.of(2026, 12, 8);

        assertThat(VietnamDatePolicy.todayVn(clock)).isEqualTo(LocalDate.of(2026, 12, 9));
        assertThat(VietnamDatePolicy.isExpired(deadline, clock)).isTrue();
        assertThat(VietnamDatePolicy.isAcceptingDeadline(deadline, clock)).isFalse();
    }

    @Test
    @DisplayName("Null and future deadlines are accepting; past deadlines are expired")
    void nullFutureAndPastDeadlines() {
        Clock clock = Clock.fixed(Instant.parse("2026-12-08T10:00:00Z"), ZoneOffset.UTC);

        assertThat(VietnamDatePolicy.isExpired(null, clock)).isFalse();
        assertThat(VietnamDatePolicy.isAcceptingDeadline(null, clock)).isTrue();
        assertThat(VietnamDatePolicy.isAcceptingDeadline(LocalDate.of(2026, 12, 9), clock)).isTrue();
        assertThat(VietnamDatePolicy.isExpired(LocalDate.of(2026, 12, 7), clock)).isTrue();
    }
}
