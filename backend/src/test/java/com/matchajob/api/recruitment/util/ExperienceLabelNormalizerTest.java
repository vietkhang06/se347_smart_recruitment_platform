package com.matchajob.api.recruitment.util;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

class ExperienceLabelNormalizerTest {

    @ParameterizedTest
    @CsvSource({
            "'No experience required', 'Không yêu cầu'",
            "'no experience', 'Không yêu cầu'",
            "'Không yêu cầu', 'Không yêu cầu'",
            "'0-1 years', 'Dưới 1 năm'",
            "'< 1 year', 'Dưới 1 năm'",
            "'1-2 years', '1-2 năm'",
            "'2-3 years', '2-3 năm'",
            "'2-4 years', '2-4 năm'",
            "'2–4 năm', '2-4 năm'",
            "'3-5 years', '3-5 năm'",
            "'5+ years', 'Trên 5 năm'",
            "'over 5 years', 'Trên 5 năm'",
            "'3 years', '3 năm'",
            "'1-3 năm', '1-3 năm'",
            "'Dưới 1 năm kinh nghiệm', 'Dưới 1 năm'",
            "'1 năm kinh nghiệm', '1 năm'",
            "'2 năm kinh nghiệm', '2 năm'",
            "'5 năm kinh nghiệm', '5 năm'",
            "'Trên 5 năm kinh nghiệm', 'Trên 5 năm'",
            "'3-5 years of experience', '3-5 năm'",
            "'2+ years experience', 'Trên 2 năm'"
    })
    void normalizesEnglishAndVietnameseVariantsToCanonicalVietnamese(String input, String expected) {
        assertThat(ExperienceLabelNormalizer.normalize(input)).isEqualTo(expected);
    }

    @Test
    void returnsNullForNullOrBlank() {
        assertThat(ExperienceLabelNormalizer.normalize(null)).isNull();
        assertThat(ExperienceLabelNormalizer.normalize("   ")).isNull();
    }
}
