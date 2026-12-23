package com.matchajob.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.MatchaJobApplication;
import com.matchajob.mail.AuthMailSender;
import com.matchajob.user.model.User;
import com.matchajob.user.repository.UserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(classes = MatchaJobApplication.class)
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "app.auth.require-email-verification=true",
        "app.auth.otp-ttl-minutes=10",
        "app.auth.otp-resend-cooldown-seconds=60",
        "app.auth.otp-max-attempts=5"
})
@DisplayName("P7-11: Email Verification OTP & Resend Integration Tests")
class EmailVerificationOtpIT {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private JdbcClient jdbcClient;

    @Autowired
    private AuthRateLimiter rateLimiter;

    @Autowired
    private TransactionTemplate transactions;

    @MockBean
    private AuthMailSender authMailSender;

    private String testEmailPrefix;

    @BeforeEach
    void setUp() {
        rateLimiter.reset();
        reset(authMailSender);
        testEmailPrefix = "otp.p7." + UUID.randomUUID().toString().substring(0, 8);
    }

    @AfterEach
    void tearDown() {
        jdbcClient.sql("DELETE FROM email_verification_otps WHERE email LIKE ?")
                .param(testEmailPrefix + "%")
                .update();
        jdbcClient.sql("DELETE FROM users WHERE email LIKE ?")
                .param(testEmailPrefix + "%")
                .update();
        rateLimiter.reset();
    }

    private void registerPendingAccount(String email) throws Exception {
        mockMvc.perform(post("/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email,
                                "password", "StrongPass#2026!",
                                "role", "CANDIDATE",
                                "full_name", "OTP Test User"
                        ))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("pending_verification"))
                .andExpect(jsonPath("$.is_verified").value(false));
    }

    private String registerAndCaptureOtp(String email) throws Exception {
        registerPendingAccount(email);
        ArgumentCaptor<String> otpCaptor = ArgumentCaptor.forClass(String.class);
        verify(authMailSender, atLeastOnce()).sendVerificationOtp(eq(email), anyString(), otpCaptor.capture(), anyInt());
        return otpCaptor.getValue();
    }

    @Test
    void registrationDispatchesOtpOnlyAfterCommit() {
        String rolledBackEmail = testEmailPrefix + ".rollback@example.com";
        transactions.executeWithoutResult(transaction -> {
            assertDoesNotThrow(() -> registerPendingAccount(rolledBackEmail));
            assertThat(userRepository.findByEmail(rolledBackEmail)).isPresent();
            verifyNoInteractions(authMailSender);
            transaction.setRollbackOnly();
        });
        assertThat(userRepository.findByEmail(rolledBackEmail)).isEmpty();
        verifyNoInteractions(authMailSender);

        String committedEmail = testEmailPrefix + ".commit@example.com";
        transactions.executeWithoutResult(transaction -> {
            assertDoesNotThrow(() -> registerPendingAccount(committedEmail));
            verifyNoInteractions(authMailSender);
        });
        assertThat(userRepository.findByEmail(committedEmail)).isPresent();
        verify(authMailSender).sendVerificationOtp(eq(committedEmail), anyString(), anyString(), eq(10));
    }

    @Test
    @DisplayName("1. Valid OTP activates account once, stores hashed OTP only, and blocks reuse")
    void verifyOtp_validThenReuse_activatesOnceAndBlocksReuse() throws Exception {
        String email = testEmailPrefix + ".valid@example.com";
        String otp = registerAndCaptureOtp(email);

        // Stored otp_hash must not equal plaintext OTP
        String storedHash = jdbcClient.sql("SELECT otp_hash FROM email_verification_otps WHERE email = ?")
                .param(email)
                .query(String.class)
                .single();
        assertThat(storedHash).hasSize(64).isNotEqualTo(otp);

        // Login blocked before verification
        mockMvc.perform(post("/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email,
                                "password", "StrongPass#2026!"
                        ))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCOUNT_NOT_ACTIVATED"));

        // Verify with valid OTP -> 200
        mockMvc.perform(post("/v1/auth/verify-email")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email, "otp", otp))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.is_verified").value(true))
                .andExpect(jsonPath("$.status").value("active"));

        User verifiedUser = userRepository.findByEmail(email).orElseThrow();
        assertThat(verifiedUser.getIsVerified()).isTrue();
        assertThat(verifiedUser.getStatus()).isEqualTo("active");

        // Login now succeeds
        mockMvc.perform(post("/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email,
                                "password", "StrongPass#2026!"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.access_token").isNotEmpty());

        // Reusing same OTP -> 409 OTP_ALREADY_USED
        mockMvc.perform(post("/v1/auth/verify-email")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email, "otp", otp))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("OTP_ALREADY_USED"));
    }

    @Test
    @DisplayName("2. Wrong OTP fails 400 and exceeding max attempts locks OTP with 429")
    void verifyOtp_wrongAndMaxAttempts_rejected() throws Exception {
        String email = testEmailPrefix + ".wrong@example.com";
        String realOtp = registerAndCaptureOtp(email);
        String wrongOtp = "000000".equals(realOtp) ? "111111" : "000000";

        for (int i = 0; i < 4; i++) {
            mockMvc.perform(post("/v1/auth/verify-email")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("email", email, "otp", wrongOtp))))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("OTP_INVALID"));
        }

        // 5th wrong attempt invalidates OTP and returns 429 RATE_LIMITED
        mockMvc.perform(post("/v1/auth/verify-email")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email, "otp", wrongOtp))))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("RATE_LIMITED"));

        // Even real OTP is now invalidated
        mockMvc.perform(post("/v1/auth/verify-email")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email, "otp", realOtp))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("OTP_INVALID"));
    }

    @Test
    @DisplayName("3. Expired OTP returns 410 OTP_EXPIRED")
    void verifyOtp_expired_returns410() throws Exception {
        String email = testEmailPrefix + ".expired@example.com";
        String otp = registerAndCaptureOtp(email);

        jdbcClient.sql("UPDATE email_verification_otps SET expires_at = ? WHERE email = ?")
                .params(Timestamp.from(Instant.now().minus(5, ChronoUnit.MINUTES)), email)
                .update();

        mockMvc.perform(post("/v1/auth/verify-email")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email, "otp", otp))))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.code").value("OTP_EXPIRED"));
    }

    @Test
    @DisplayName("4. Resend enforces cooldown (429), invalidates old OTP, and accepts new OTP")
    void resendOtp_cooldownAndOldOtpInvalidation() throws Exception {
        String email = testEmailPrefix + ".resend@example.com";
        String firstOtp = registerAndCaptureOtp(email);

        // Immediate resend within 60s cooldown -> 429
        mockMvc.perform(post("/v1/auth/resend-otp")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email))))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"))
                .andExpect(jsonPath("$.code").value("RATE_LIMITED"));

        // Backdate created_at beyond cooldown
        jdbcClient.sql("UPDATE email_verification_otps SET created_at = ? WHERE email = ?")
                .params(Timestamp.from(Instant.now().minus(120, ChronoUnit.SECONDS)), email)
                .update();

        reset(authMailSender);
        mockMvc.perform(post("/v1/auth/resend-otp")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cooldown_seconds").value(60));

        ArgumentCaptor<String> newOtpCaptor = ArgumentCaptor.forClass(String.class);
        verify(authMailSender).sendVerificationOtp(eq(email), anyString(), newOtpCaptor.capture(), anyInt());
        String secondOtp = newOtpCaptor.getValue();

        mockMvc.perform(post("/v1/auth/verify-email")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email, "otp", firstOtp))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("OTP_INVALID"));

        // New OTP succeeds
        mockMvc.perform(post("/v1/auth/verify-email")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email, "otp", secondOtp))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.is_verified").value(true));
    }

    @Test
    @DisplayName("5. Concurrent verification of the same OTP allows exactly one winner")
    void verifyOtp_concurrentRace_allowsExactlyOneWinner() throws Exception {
        String email = testEmailPrefix + ".race@example.com";
        String otp = registerAndCaptureOtp(email);
        String payload = objectMapper.writeValueAsString(Map.of("email", email, "otp", otp));

        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);

        try {
            var task = (java.util.concurrent.Callable<Integer>) () -> {
                ready.countDown();
                start.await();
                return mockMvc.perform(post("/v1/auth/verify-email")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(payload))
                        .andReturn().getResponse().getStatus();
            };

            Future<Integer> f1 = pool.submit(task);
            Future<Integer> f2 = pool.submit(task);
            ready.await();
            start.countDown();

            List<Integer> statuses = List.of(f1.get(), f2.get());
            assertThat(statuses).containsExactlyInAnyOrder(200, 409);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    @DisplayName("6. Concurrent resend-otp after cooldown allows exactly one 200 and rejects the other with 429")
    void resendOtp_concurrentRace_allowsExactlyOneWinner() throws Exception {
        String email = testEmailPrefix + ".resendrace@example.com";
        registerAndCaptureOtp(email);
        jdbcClient.sql("UPDATE email_verification_otps SET created_at = ? WHERE email = ?")
                .params(Timestamp.from(Instant.now().minus(120, ChronoUnit.SECONDS)), email)
                .update();

        String payload = objectMapper.writeValueAsString(Map.of("email", email));
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        try {
            var task = (java.util.concurrent.Callable<Integer>) () -> {
                ready.countDown();
                start.await();
                return mockMvc.perform(post("/v1/auth/resend-otp")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(payload))
                        .andReturn().getResponse().getStatus();
            };

            Future<Integer> f1 = pool.submit(task);
            Future<Integer> f2 = pool.submit(task);
            ready.await();
            start.countDown();

            List<Integer> statuses = List.of(f1.get(), f2.get());
            assertThat(statuses).containsExactlyInAnyOrder(200, 429);
        } finally {
            pool.shutdownNow();
        }
    }
}
