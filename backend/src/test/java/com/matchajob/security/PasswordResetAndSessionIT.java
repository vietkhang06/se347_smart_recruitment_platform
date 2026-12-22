package com.matchajob.security;

import com.fasterxml.jackson.databind.JsonNode;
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
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.support.TransactionTemplate;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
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
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(classes = MatchaJobApplication.class)
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DisplayName("P7-12: Forgot/Reset/Change Password, Concurrency, Rate Limit & Session Revocation IT")
class PasswordResetAndSessionIT {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JdbcClient jdbcClient;

    @Autowired
    private AuthRateLimiter rateLimiter;

    @Autowired
    private TransactionTemplate transactions;

    @MockBean
    private AuthMailSender authMailSender;

    private String emailPrefix;

    @BeforeEach
    void setUp() {
        rateLimiter.reset();
        reset(authMailSender);
        emailPrefix = "pw.p7." + UUID.randomUUID().toString().substring(0, 8);
    }

    @AfterEach
    void tearDown() {
        jdbcClient.sql("DELETE FROM password_reset_tokens WHERE user_id IN (SELECT id FROM users WHERE email LIKE ?)")
                .param(emailPrefix + "%")
                .update();
        jdbcClient.sql("DELETE FROM users WHERE email LIKE ?")
                .param(emailPrefix + "%")
                .update();
        rateLimiter.reset();
    }

    private User createActiveUser(String email, String rawPassword) {
        return userRepository.saveAndFlush(User.builder()
                .email(email)
                .passwordHash(passwordEncoder.encode(rawPassword))
                .fullName("Password Test User")
                .role("candidate")
                .status("active")
                .isVerified(true)
                .tokenVersion(0)
                .createdAt(Instant.now())
                .updatedAt(Instant.now())
                .build());
    }

    private String login(String email, String password) throws Exception {
        String json = mockMvc.perform(post("/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email, "password", password))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode node = objectMapper.readTree(json);
        return node.get("access_token").asText();
    }

    private void requestReset(String email) throws Exception {
        mockMvc.perform(post("/v1/auth/forgot-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", email))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.dev_reset_path").doesNotExist());
    }

    private String requestResetAndExtractRawToken(String email) throws Exception {
        requestReset(email);
        ArgumentCaptor<String> linkCaptor = ArgumentCaptor.forClass(String.class);
        verify(authMailSender).sendPasswordReset(eq(email), anyString(), linkCaptor.capture(), anyInt());
        String link = linkCaptor.getValue();
        int idx = link.indexOf("token=");
        int endIdx = link.indexOf('&', idx);
        String encoded = endIdx > 0 ? link.substring(idx + 6, endIdx) : link.substring(idx + 6);
        return URLDecoder.decode(encoded, StandardCharsets.UTF_8);
    }

    @Test
    void forgotPasswordDispatchesMailOnlyAfterCommit() {
        String email = emailPrefix + ".mail@example.com";
        User user = createActiveUser(email, "OldPass#2026!");

        transactions.executeWithoutResult(transaction -> {
            assertDoesNotThrow(() -> requestReset(email));
            verifyNoInteractions(authMailSender);
            transaction.setRollbackOnly();
        });
        verifyNoInteractions(authMailSender);
        assertThat(jdbcClient.sql("SELECT count(*) FROM password_reset_tokens WHERE user_id = ?")
                .param(user.getId()).query(Long.class).single()).isZero();

        transactions.executeWithoutResult(transaction -> {
            assertDoesNotThrow(() -> requestReset(email));
            verifyNoInteractions(authMailSender);
        });
        verify(authMailSender).sendPasswordReset(eq(email), anyString(), anyString(), anyInt());
        assertThat(jdbcClient.sql("SELECT count(*) FROM password_reset_tokens WHERE user_id = ?")
                .param(user.getId()).query(Long.class).single()).isEqualTo(1L);
    }

    @Test
    @DisplayName("1. Forgot-password returns identical generic response for existing vs unknown email and enforces rate limit")
    void forgotPassword_uniformResponseAndRateLimit() throws Exception {
        String existingEmail = emailPrefix + ".exists@example.com";
        String unknownEmail = emailPrefix + ".unknown@example.com";
        createActiveUser(existingEmail, "OldPass#2026!");

        String existingResp = mockMvc.perform(post("/v1/auth/forgot-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", existingEmail))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        String unknownResp = mockMvc.perform(post("/v1/auth/forgot-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", unknownEmail))))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        assertThat(objectMapper.readTree(existingResp).get("message").asText())
                .isEqualTo(objectMapper.readTree(unknownResp).get("message").asText());

        // 4 more calls for existingEmail -> 5th total succeeds, 6th returns 429 RATE_LIMITED
        for (int i = 0; i < 4; i++) {
            mockMvc.perform(post("/v1/auth/forgot-password")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of("email", existingEmail))))
                    .andExpect(status().isOk());
        }
        mockMvc.perform(post("/v1/auth/forgot-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("email", existingEmail))))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("RATE_LIMITED"));
    }

    @Test
    @DisplayName("2. Invalid and expired reset tokens return 410")
    void resetPassword_invalidAndExpired_returns410() throws Exception {
        String email = emailPrefix + ".exp@example.com";
        User user = createActiveUser(email, "OldPass#2026!");

        // Invalid token
        mockMvc.perform(post("/v1/auth/reset-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "token", "totally-invalid-token",
                                "newPassword", "NewStrong#2026!"
                        ))))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.code").value("RESET_TOKEN_INVALID"));

        String rawToken = requestResetAndExtractRawToken(email);
        jdbcClient.sql("UPDATE password_reset_tokens SET expires_at = ? WHERE user_id = ?")
                .params(Timestamp.from(Instant.now().minus(1, ChronoUnit.MINUTES)), user.getId())
                .update();

        mockMvc.perform(post("/v1/auth/reset-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "token", rawToken,
                                "newPassword", "NewStrong#2026!"
                        ))))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.code").value("RESET_TOKEN_EXPIRED"));
    }

    @Test
    @DisplayName("3. Concurrent reset using the same token allows exactly one winner and revokes prior access tokens")
    void resetPassword_concurrentRaceAndSessionRevocation() throws Exception {
        String email = emailPrefix + ".race@example.com";
        createActiveUser(email, "OldPass#2026!");
        String firstSession = login(email, "OldPass#2026!");
        // The JWT uses second-precision timestamps, so issue the second session in a different second.
        Thread.sleep(1000);
        String secondSession = login(email, "OldPass#2026!");
        assertThat(firstSession.equals(secondSession)).isFalse();
        List<String> oldSessions = List.of(firstSession, secondSession);
        for (String session : oldSessions) {
            mockMvc.perform(get("/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + session))
                    .andExpect(status().isOk());
        }

        String rawToken = requestResetAndExtractRawToken(email);
        String resetPayload = objectMapper.writeValueAsString(Map.of(
                "token", rawToken,
                "newPassword", "ResetStrong#2026!"
        ));

        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        try {
            var task = (java.util.concurrent.Callable<Integer>) () -> {
                ready.countDown();
                start.await();
                return mockMvc.perform(post("/v1/auth/reset-password")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(resetPayload))
                        .andReturn().getResponse().getStatus();
            };

            Future<Integer> f1 = pool.submit(task);
            Future<Integer> f2 = pool.submit(task);
            ready.await();
            start.countDown();

            List<Integer> statuses = List.of(f1.get(), f2.get());
            assertThat(statuses).containsExactlyInAnyOrder(200, 410);
        } finally {
            pool.shutdownNow();
        }

        for (String session : oldSessions) {
            mockMvc.perform(get("/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + session))
                    .andExpect(status().isUnauthorized());
        }

        // New password works and issues fresh valid JWT
        String newAccessToken = login(email, "ResetStrong#2026!");
        mockMvc.perform(get("/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + newAccessToken))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("4. Change password verifies current password, revokes old access tokens, and accepts new login")
    void changePassword_verifiesCurrentAndRevokesOldAccessToken() throws Exception {
        String email = emailPrefix + ".chg@example.com";
        createActiveUser(email, "InitPass#2026!");
        String oldToken = login(email, "InitPass#2026!");

        // Wrong current password -> 400
        mockMvc.perform(post("/v1/users/me/change-password")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + oldToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "currentPassword", "WrongPass#2026!",
                                "newPassword", "UpdatedPass#2026!"
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_CURRENT_PASSWORD"));

        // Valid change -> 200
        mockMvc.perform(post("/v1/users/me/change-password")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + oldToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "currentPassword", "InitPass#2026!",
                                "newPassword", "UpdatedPass#2026!"
                        ))))
                .andExpect(status().isOk());

        // Prior access token is immediately revoked (401)
        mockMvc.perform(get("/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + oldToken))
                .andExpect(status().isUnauthorized());

        // Re-login with new password succeeds
        String newToken = login(email, "UpdatedPass#2026!");
        mockMvc.perform(get("/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + newToken))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("5. Concurrent login vs change-password does not overwrite password_hash or token_version")
    void loginVsChangePassword_concurrentRace_noStaleOverwrite() throws Exception {
        String email = emailPrefix + ".loginrace@example.com";
        User user = createActiveUser(email, "InitRace#2026!");
        String preChangeToken = login(email, "InitRace#2026!");

        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        try {
            Future<String> loginFuture = pool.submit(() -> {
                ready.countDown();
                start.await();
                var res = mockMvc.perform(post("/v1/auth/login")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(Map.of(
                                        "email", email,
                                        "password", "InitRace#2026!"
                                ))))
                        .andReturn()
                        .getResponse();
                if (res.getStatus() == 200) {
                    return objectMapper.readTree(res.getContentAsString()).path("access_token").asText("");
                }
                return "STATUS:" + res.getStatus();
            });

            Future<Integer> changeFuture = pool.submit(() -> {
                ready.countDown();
                start.await();
                return mockMvc.perform(post("/v1/users/me/change-password")
                                .header(HttpHeaders.AUTHORIZATION, "Bearer " + preChangeToken)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(Map.of(
                                        "currentPassword", "InitRace#2026!",
                                        "newPassword", "NewRace#2026!"
                                ))))
                        .andReturn()
                        .getResponse()
                        .getStatus();
            });

            ready.await();
            start.countDown();

            String loginOutcome = loginFuture.get();
            assertThat(changeFuture.get()).isEqualTo(200);

            // If concurrent login succeeded before change-password committed, its tv=0 token MUST now be rejected
            if (!loginOutcome.startsWith("STATUS:")) {
                mockMvc.perform(get("/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + loginOutcome))
                        .andExpect(status().isUnauthorized());
            }
        } finally {
            pool.shutdownNow();
        }

        Integer finalVersion = jdbcClient.sql("SELECT token_version FROM users WHERE id = ?")
                .param(user.getId())
                .query(Integer.class)
                .single();
        assertThat(finalVersion).isEqualTo(1);

        mockMvc.perform(get("/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + preChangeToken))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email,
                                "password", "InitRace#2026!"
                        ))))
                .andExpect(status().isUnauthorized());

        String freshToken = login(email, "NewRace#2026!");
        mockMvc.perform(get("/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + freshToken))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("6. Concurrent reset-password vs change-password serializes cleanly with zero lost token_version updates")
    void resetVsChangePassword_concurrentRace_serializesCleanly() throws Exception {
        String email = emailPrefix + ".pwvsrace@example.com";
        User user = createActiveUser(email, "FirstPass#2026!");
        String oldToken = login(email, "FirstPass#2026!");

        String rawResetToken = requestResetAndExtractRawToken(email);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        try {
            Future<Integer> resetFuture = pool.submit(() -> {
                ready.countDown();
                start.await();
                return mockMvc.perform(post("/v1/auth/reset-password")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(Map.of(
                                        "token", rawResetToken,
                                        "newPassword", "ResetWins#2026!"
                                ))))
                        .andReturn()
                        .getResponse()
                        .getStatus();
            });

            Future<Integer> changeFuture = pool.submit(() -> {
                ready.countDown();
                start.await();
                return mockMvc.perform(post("/v1/users/me/change-password")
                                .header(HttpHeaders.AUTHORIZATION, "Bearer " + oldToken)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(Map.of(
                                        "currentPassword", "FirstPass#2026!",
                                        "newPassword", "ChangeWins#2026!"
                                ))))
                        .andReturn()
                        .getResponse()
                        .getStatus();
            });

            ready.await();
            start.countDown();

            int resetStatus = resetFuture.get();
            int changeStatus = changeFuture.get();
            assertThat(List.of(resetStatus, changeStatus))
                    .isIn(List.of(200, 400), List.of(410, 200));

            String winningPassword = resetStatus == 200 ? "ResetWins#2026!" : "ChangeWins#2026!";

            Integer versionAfterRace = jdbcClient.sql("SELECT token_version FROM users WHERE id = ?")
                    .param(user.getId())
                    .query(Integer.class)
                    .single();
            assertThat(versionAfterRace).isEqualTo(1);

            mockMvc.perform(get("/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + oldToken))
                    .andExpect(status().isUnauthorized());

            String v1Token = login(email, winningPassword);
            mockMvc.perform(post("/v1/users/me/change-password")
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + v1Token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of(
                                    "currentPassword", winningPassword,
                                    "newPassword", "FinalPass#2026!"
                            ))))
                    .andExpect(status().isOk());

            Integer versionAfterSecondChange = jdbcClient.sql("SELECT token_version FROM users WHERE id = ?")
                    .param(user.getId())
                    .query(Integer.class)
                    .single();
            assertThat(versionAfterSecondChange).isEqualTo(2);

            mockMvc.perform(get("/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + v1Token))
                    .andExpect(status().isUnauthorized());
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    @DisplayName("7. Spoofed X-Forwarded-For headers from untrusted remoteAddr cannot bypass reset-password IP rate limit")
    void resetPassword_spoofedXForwardedFor_cannotBypassIpRateLimit() throws Exception {
        for (int i = 0; i < 10; i++) {
            mockMvc.perform(post("/v1/auth/reset-password")
                            .header("X-Forwarded-For", "203.0.113." + (10 + i))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of(
                                    "token", "non-existent-token-" + i,
                                    "newPassword", "StrongPass#2026!"
                            ))))
                    .andExpect(status().isGone());
        }

        mockMvc.perform(post("/v1/auth/reset-password")
                        .header("X-Forwarded-For", "203.0.113.250")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "token", "non-existent-token-11",
                                "newPassword", "StrongPass#2026!"
                        ))))
                .andExpect(status().isTooManyRequests());
    }
}
