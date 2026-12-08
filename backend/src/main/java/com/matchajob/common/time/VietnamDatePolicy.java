package com.matchajob.common.time;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;

/**
 * Unified Vietnam DATE policy (Asia/Ho_Chi_Minh, UTC+7) for job deadlines.
 * A job with deadline == today (Vietnam date) remains open until 23:59:59+07:00.
 * A job with deadline &lt; today (Vietnam date) is expired.
 */
public final class VietnamDatePolicy {

    public static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private VietnamDatePolicy() {
    }

    public static LocalDate todayVn() {
        return LocalDate.now(VN_ZONE);
    }

    public static LocalDate todayVn(Clock clock) {
        Clock effectiveClock = clock != null ? clock : Clock.systemUTC();
        return LocalDate.now(effectiveClock.withZone(VN_ZONE));
    }

    public static boolean isExpired(LocalDate deadline) {
        return isExpired(deadline, Clock.systemUTC());
    }

    public static boolean isExpired(LocalDate deadline, Clock clock) {
        return deadline != null && deadline.isBefore(todayVn(clock));
    }

    public static boolean isAcceptingDeadline(LocalDate deadline) {
        return !isExpired(deadline);
    }

    public static boolean isAcceptingDeadline(LocalDate deadline, Clock clock) {
        return !isExpired(deadline, clock);
    }
}
