package com.matchajob.auth.service;

import com.matchajob.auth.dto.*;
import com.matchajob.auth.exception.*;
import com.matchajob.auth.model.PasswordResetToken;
import com.matchajob.auth.repository.PasswordResetTokenRepository;
import com.matchajob.mail.AuthMailSender;
import com.matchajob.security.AuthRateLimiter;
import com.matchajob.user.exception.UserNotFoundException;
import com.matchajob.user.model.User;
import com.matchajob.user.repository.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;
import java.util.regex.Pattern;

@Slf4j
@Service
public class PasswordManagementService {

    private static final int MIN_PASSWORD_LENGTH = 8;
    private static final int MAX_PASSWORD_BYTES = 72;
    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[A-Za-z0-9+_.-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$");
    private static final Pattern UPPERCASE_PATTERN = Pattern.compile("[A-Z]");
    private static final Pattern LOWERCASE_PATTERN = Pattern.compile("[a-z]");
    private static final Pattern DIGIT_PATTERN = Pattern.compile("\\d");
    private static final Pattern SPECIAL_PATTERN = Pattern.compile("[^A-Za-z0-9\\s]");

    private static final String GENERIC_FORGOT_MESSAGE =
            "Nếu địa chỉ email này tồn tại trong hệ thống, chúng tôi đã gửi hướng dẫn khôi phục mật khẩu tới hộp thư của bạn.";

    private final SecureRandom secureRandom = new SecureRandom();
    private final UserRepository userRepository;
    private final PasswordResetTokenRepository tokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final Environment environment;
    private final AuthRateLimiter rateLimiter;
    private final AuthMailSender mailSender;
    private final String frontendBaseUrl;
    private final int tokenTtlMinutes;
    private final boolean exposeDevResetToken;

    public PasswordManagementService(
            UserRepository userRepository,
            PasswordResetTokenRepository tokenRepository,
            PasswordEncoder passwordEncoder,
            Environment environment,
            @Value("${app.auth.reset-token-ttl-minutes:15}") int tokenTtlMinutes,
            @Value("${app.auth.expose-dev-reset-token:false}") boolean exposeDevResetToken
    ) {
        this(userRepository, tokenRepository, passwordEncoder, environment, null, null,
                "http://localhost:5173", tokenTtlMinutes, exposeDevResetToken);
    }

    @Autowired
    public PasswordManagementService(
            UserRepository userRepository,
            PasswordResetTokenRepository tokenRepository,
            PasswordEncoder passwordEncoder,
            Environment environment,
            @Autowired(required = false) AuthRateLimiter rateLimiter,
            @Autowired(required = false) AuthMailSender mailSender,
            @Value("${app.frontend.base-url:http://localhost:5173}") String frontendBaseUrl,
            @Value("${app.auth.reset-token-ttl-minutes:15}") int tokenTtlMinutes,
            @Value("${app.auth.expose-dev-reset-token:false}") boolean exposeDevResetToken
    ) {
        this.userRepository = userRepository;
        this.tokenRepository = tokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.environment = environment;
        this.rateLimiter = rateLimiter;
        this.mailSender = mailSender;
        this.frontendBaseUrl = frontendBaseUrl != null ? frontendBaseUrl.replaceAll("/+$", "") : "http://localhost:5173";
        this.tokenTtlMinutes = Math.max(5, tokenTtlMinutes);
        this.exposeDevResetToken = exposeDevResetToken;
    }

    @Transactional
    public ForgotPasswordResponse requestPasswordReset(ForgotPasswordRequest request) {
        if (request == null || request.getEmail() == null || request.getEmail().isBlank()) {
            throw new AuthValidationException("Email is required");
        }
        String normalizedEmail = AuthService.normalizeEmail(request.getEmail());
        if (!EMAIL_PATTERN.matcher(normalizedEmail).matches() || normalizedEmail.length() > 255) {
            throw new AuthValidationException("Email must be a valid email address");
        }
        if (rateLimiter != null) {
            rateLimiter.checkAndConsume("forgot-password:" + normalizedEmail, 5, Duration.ofMinutes(15));
        }

        User user = userRepository.findByEmail(normalizedEmail).orElse(null);
        String devResetPath = null;

        if (user != null && user.getDeletedAt() == null && !"suspended".equalsIgnoreCase(user.getStatus())) {
            Instant now = Instant.now();
            tokenRepository.invalidateActiveTokensForUser(user.getId(), now);

            String rawToken = generateSecureToken();
            String tokenHash = sha256Hex(rawToken);
            Instant expiresAt = now.plus(Duration.ofMinutes(tokenTtlMinutes));

            PasswordResetToken resetToken = PasswordResetToken.builder()
                    .userId(user.getId())
                    .tokenHash(tokenHash)
                    .expiresAt(expiresAt)
                    .createdAt(now)
                    .build();
            tokenRepository.save(resetToken);

            log.info("Issued password reset token for user {} (expires in {} min)", user.getId(), tokenTtlMinutes);

            String resetPath = "/reset-password?token="
                    + URLEncoder.encode(rawToken, StandardCharsets.UTF_8)
                    + "&email="
                    + URLEncoder.encode(normalizedEmail, StandardCharsets.UTF_8);

            if (mailSender != null) {
                String fullResetLink = frontendBaseUrl + resetPath;
                sendResetMailAfterCommit(user.getEmail(), user.getFullName(), fullResetLink);
            }

            if (canExposeDevResetToken()) {
                devResetPath = resetPath;
            }
        } else {
            log.debug("Password reset requested for non-active or unknown email");
        }

        return ForgotPasswordResponse.builder()
                .message(GENERIC_FORGOT_MESSAGE)
                .expiresInMinutes(tokenTtlMinutes)
                .devResetPath(devResetPath)
                .build();
    }

    @Transactional
    public PasswordActionResponse resetPassword(ResetPasswordRequest request) {
        return resetPassword(request, "unknown");
    }

    @Transactional
    public PasswordActionResponse resetPassword(ResetPasswordRequest request, String clientIp) {
        if (request == null || request.getToken() == null || request.getToken().isBlank()) {
            throw new ResetTokenInvalidException("Reset token is missing or invalid");
        }

        validateStrongPassword(request.getNewPassword());

        String normalizedIp = (clientIp != null && !clientIp.isBlank()) ? clientIp.trim() : "unknown";
        if (rateLimiter != null) {
            rateLimiter.checkAndConsume("reset-password:ip:" + normalizedIp, 10, Duration.ofMinutes(15));
        }

        String tokenHash = sha256Hex(request.getToken().trim());

        PasswordResetToken candidate = tokenRepository.findByTokenHash(tokenHash)
                .orElseThrow(() -> new ResetTokenInvalidException("Reset token is invalid"));
        userRepository.acquireAdvisoryXactLock(candidate.getUserId().getMostSignificantBits());

        Instant now = Instant.now();
        int consumed = tokenRepository.consumeTokenAtomically(tokenHash, now);
        if (consumed != 1) {
            PasswordResetToken resetToken = tokenRepository.findByTokenHash(tokenHash)
                    .orElseThrow(() -> new ResetTokenInvalidException("Reset token is invalid"));
            if (resetToken.getUsedAt() != null) {
                throw new ResetTokenInvalidException("Reset token has already been used");
            }
            if (!resetToken.getExpiresAt().isAfter(now)) {
                throw new ResetTokenExpiredException("Reset token has expired");
            }
            throw new ResetTokenInvalidException("Reset token is invalid");
        }

        User user = userRepository.findById(candidate.getUserId())
                .orElseThrow(() -> new ResetTokenInvalidException("Associated account no longer exists"));
        if (user.getDeletedAt() != null) {
            throw new ResetTokenInvalidException("Associated account no longer exists");
        }
        if ("suspended".equalsIgnoreCase(user.getStatus())) {
            throw new AccountSuspendedException("Account has been suspended");
        }

        String encodedPassword = passwordEncoder.encode(request.getNewPassword());
        int updated = userRepository.updatePasswordAndIncrementTokenVersionAtomically(user.getId(), encodedPassword, now);
        if (updated != 1) {
            throw new ResetTokenInvalidException("Associated account no longer exists");
        }

        tokenRepository.invalidateActiveTokensForUser(user.getId(), now);

        log.info("Password reset completed and sessions revoked for user {}", user.getId());

        return PasswordActionResponse.builder()
                .message("Mật khẩu đã được đặt lại thành công.")
                .updatedAt(now)
                .build();
    }

    @Transactional
    public PasswordActionResponse changePassword(UUID userId, ChangePasswordRequest request) {
        if (userId == null) {
            throw new UserNotFoundException("User ID cannot be null");
        }
        if (request == null || request.getCurrentPassword() == null || request.getCurrentPassword().isBlank()) {
            throw new AuthValidationException("Current password is required");
        }

        if (rateLimiter != null) {
            rateLimiter.checkAndConsume("change-password:" + userId, 10, Duration.ofMinutes(15));
        }

        validateStrongPassword(request.getNewPassword());

        userRepository.acquireAdvisoryXactLock(userId.getMostSignificantBits());

        User user = userRepository.findById(userId)
                .orElseThrow(() -> new UserNotFoundException("User not found with id: " + userId));
        if (user.getDeletedAt() != null) {
            throw new UserNotFoundException("User has been deleted");
        }
        if ("suspended".equalsIgnoreCase(user.getStatus())) {
            throw new AccountSuspendedException("Account has been suspended");
        }

        if (!passwordEncoder.matches(request.getCurrentPassword(), user.getPasswordHash())) {
            throw new InvalidCurrentPasswordException("Current password is incorrect");
        }

        if (passwordEncoder.matches(request.getNewPassword(), user.getPasswordHash())) {
            throw new SamePasswordException("New password must be different from the current password");
        }

        Instant now = Instant.now();
        int updated = userRepository.updatePasswordAndIncrementTokenVersionAtomically(
                user.getId(),
                passwordEncoder.encode(request.getNewPassword()),
                now
        );
        if (updated != 1) {
            throw new UserNotFoundException("User has been deleted");
        }
        tokenRepository.invalidateActiveTokensForUser(user.getId(), now);

        log.info("User {} changed password successfully and revoked prior sessions", user.getId());

        return PasswordActionResponse.builder()
                .message("Đổi mật khẩu thành công.")
                .updatedAt(now)
                .build();
    }

    private void sendResetMailAfterCommit(String toEmail, String fullName, String resetLink) {
        Runnable task = () -> {
            try {
                mailSender.sendPasswordReset(toEmail, fullName, resetLink, tokenTtlMinutes);
            } catch (RuntimeException ex) {
                log.error("Failed to send password reset email [cause={}]", ex.getClass().getSimpleName());
            }
        };
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    task.run();
                }
            });
        } else {
            task.run();
        }
    }

    private void validateStrongPassword(String password) {
        if (password == null || password.length() < MIN_PASSWORD_LENGTH) {
            throw new AuthValidationException("Password must be at least 8 characters");
        }
        if (password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
            throw new AuthValidationException("Password must not exceed 72 bytes UTF-8");
        }
        if (!UPPERCASE_PATTERN.matcher(password).find()
                || !LOWERCASE_PATTERN.matcher(password).find()
                || !DIGIT_PATTERN.matcher(password).find()
                || !SPECIAL_PATTERN.matcher(password).find()) {
            throw new AuthValidationException(
                    "Password must include uppercase, lowercase, number, and special character"
            );
        }
    }

    private boolean canExposeDevResetToken() {
        if (!exposeDevResetToken) {
            return false;
        }
        if (environment != null) {
            boolean isProdProfile = Arrays.stream(environment.getActiveProfiles())
                    .anyMatch(p -> "prod".equalsIgnoreCase(p) || "production".equalsIgnoreCase(p));
            if (isProdProfile) {
                return false;
            }
        }
        return true;
    }

    private String generateSecureToken() {
        byte[] bytes = new byte[32];
        secureRandom.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    static String sha256Hex(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hashed = digest.digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hashed);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 algorithm not available", ex);
        }
    }
}
