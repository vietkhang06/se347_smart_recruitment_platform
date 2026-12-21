package com.matchajob.api.recruitment.util;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Normalizes job experience labels to canonical Vietnamese display strings
 * so both list and detail APIs return consistent Vietnamese labels for FE.
 */
public final class ExperienceLabelNormalizer {

    private static final String OPTIONAL_SUFFIX = "(?:\\s+(?:kinh\\s+nghiệm|of\\s+experience|experience))?";

    private static final Pattern RANGE_YEARS_PATTERN =
            Pattern.compile("^(\\d+)\\s*[-–—]\\s*(\\d+)\\s*(?:years?|yrs?|năm)" + OPTIONAL_SUFFIX + "$", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern PLUS_YEARS_PATTERN =
            Pattern.compile("^(\\d+)\\s*\\+\\s*(?:years?|yrs?|năm)" + OPTIONAL_SUFFIX + "$", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern OVER_YEARS_PATTERN =
            Pattern.compile("^(?:over|>|trên)\\s*(\\d+)\\s*(?:years?|yrs?|năm)" + OPTIONAL_SUFFIX + "$", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern UNDER_ONE_PATTERN =
            Pattern.compile("^(?:under|<|dưới)\\s*1\\s*(?:year|yr|năm)" + OPTIONAL_SUFFIX + "$", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern SINGLE_YEAR_PATTERN =
            Pattern.compile("^(\\d+)\\s*(?:years?|yrs?|năm)" + OPTIONAL_SUFFIX + "$", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private ExperienceLabelNormalizer() {
    }

    public static String normalize(String raw) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.trim().replaceAll("\\s+", " ");
        if (trimmed.isEmpty()) {
            return null;
        }

        String lower = trimmed.toLowerCase(Locale.ROOT);
        if (lower.equals("no experience required")
                || lower.equals("no experience")
                || lower.equals("none")
                || lower.equals("0")
                || lower.equals("không yêu cầu")
                || lower.equals("không yêu cầu kinh nghiệm")) {
            return "Không yêu cầu";
        }

        if (UNDER_ONE_PATTERN.matcher(trimmed).matches()
                || lower.equals("0-1 years")
                || lower.equals("0-1 year")
                || lower.equals("0-1 năm")
                || lower.equals("0 - 1 years")
                || lower.equals("0 - 1 năm")) {
            return "Dưới 1 năm";
        }

        Matcher rangeMatcher = RANGE_YEARS_PATTERN.matcher(trimmed);
        if (rangeMatcher.matches()) {
            String min = rangeMatcher.group(1);
            String max = rangeMatcher.group(2);
            if ("0".equals(min) && "1".equals(max)) {
                return "Dưới 1 năm";
            }
            return min + "-" + max + " năm";
        }

        Matcher plusMatcher = PLUS_YEARS_PATTERN.matcher(trimmed);
        if (plusMatcher.matches()) {
            return "Trên " + plusMatcher.group(1) + " năm";
        }

        Matcher overMatcher = OVER_YEARS_PATTERN.matcher(trimmed);
        if (overMatcher.matches()) {
            return "Trên " + overMatcher.group(1) + " năm";
        }

        Matcher singleMatcher = SINGLE_YEAR_PATTERN.matcher(trimmed);
        if (singleMatcher.matches()) {
            String n = singleMatcher.group(1);
            if ("0".equals(n)) {
                return "Không yêu cầu";
            }
            return n + " năm";
        }

        return trimmed;
    }
}
