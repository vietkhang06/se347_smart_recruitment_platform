package com.matchajob.auth.service;

import com.matchajob.auth.dto.OtpActionResponse;
import com.matchajob.auth.dto.ResendOtpRequest;
import com.matchajob.auth.dto.VerifyEmailOtpRequest;
import com.matchajob.auth.exception.*;
import com.matchajob.auth.model.EmailVerificationOtp;
import com.matchajob.auth.repository.EmailVerificationOtpRepository;
import com.matchajob.mail.AuthMailSender;
import com.matchajob.security.AuthRateLimiter;
import com.matchajob.user.model.User;
import com.matchajob.user.repository.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Optional;

@Slf4j
@Service
public class EmailVerificationService {

    private static final int RATE_LIMIT_MAX_RESEND = 5;
    private static final int RATE_LIMIT_MAX_VERIFY = 10;
    private static final Duration RATE_LIMIT_WINDOW = Duration.ofMinutes(15);

    private final SecureRandom secureRandom = new SecureRandom();
    private final UserRepository userRepository;
    private final EmailVerificationOtpRepository otpRepository;
    private final AuthMailSender mailSender;
    private final AuthRateLimiter rateLimiter;
    private final int otpTtlMinutes;
    private final int resendCooldownSeconds;
    private final int maxAttempts;

    public EmailVerificationService(
            UserRepository userRepository,
            EmailVerificationOtpRepository otpRepository,
            AuthMailSender mailSender,
            AuthRateLimiter rateLimiter,
            @Value("${app.auth.otp-ttl-minutes:10}") int otpTtlMinutes,
            @Value("${app.auth.otp-resend-cooldown-seconds:60}") int resendCooldownSeconds,
            @Value("${app.auth.otp-max-attempts:5}") int maxAttempts
    ) {
        this.userRepository = userRepository;
        this.otpRepository = otpRepository;
        this.mailSender = mailSender;
        this.rateLimiter = rateLimiter;
        this.otpTtlMinutes = Math.max(1, otpTtlMinutes);
        this.resendCooldownSeconds = Math.max(0, resendCooldownSeconds);
        this.maxAttempts = Math.max(1, maxAttempts);
    }

    /**
     * Issues a new 6-digit OTP for a pending user, invalidating any prior active OTPs,
     * and dispatches it via the configured AuthMailSender.
     */
    @Transactional
    public void issueAndSendInitialOtp(User user) {
        if (user == null || user.getId() == null || user.getEmail() == null) {
            return;
        }
        Instant now = Instant.now();
        String normalizedEmail = AuthService.normalizeEmail(user.getEmail());
        String previousHash = otpRepository.findTopByEmailOrderByCreatedAtDesc(normalizedEmail)
                .map(EmailVerificationOtp::getOtpHash)
                .orElse(null);
        otpRepository.invalidateActiveOtpsForUser(user.getId(), now);

        String rawOtp;
        String otpHash;
        do {
            rawOtp = generateSixDigitOtp();
            otpHash = sha256Hex(rawOtp);
        } while (otpHash.equals(previousHash));

        EmailVerificationOtp otp = EmailVerificationOtp.builder()
                .userId(user.getId())
                .email(normalizedEmail)
                .otpHash(otpHash)
                .expiresAt(now.plus(Duration.ofMinutes(otpTtlMinutes)))
                .attemptCount(0)
                .createdAt(now)
                .build();
        otpRepository.saveAndFlush(otp);

        sendOtpAfterCommit(user.getEmail(), user.getFullName(), rawOtp);
        log.info("Issued verification OTP for user {} (ttl={}m)", user.getId(), otpTtlMinutes);
    }

    @Transactional
    public OtpActionResponse resendOtp(ResendOtpRequest request) {
        if (request == null || request.getEmail() == null || request.getEmail().isBlank()) {
            throw new AuthValidationException("Email is required");
        }
        String normalizedEmail = AuthService.normalizeEmail(request.getEmail());

        Optional<User> userOpt = userRepository.findByEmail(normalizedEmail);
        if (userOpt.isEmpty() || userOpt.get().getDeletedAt() != null
                || "suspended".equalsIgnoreCase(userOpt.get().getStatus())
                || (Boolean.TRUE.equals(userOpt.get().getIsVerified())
                        && "active".equalsIgnoreCase(userOpt.get().getStatus()))) {
            // Uniform response prevents email/status enumeration on public endpoint
            return OtpActionResponse.builder()
                    .message("Nếu email tồn tại và chưa xác thực, mã OTP mới đã được gửi.")
                    .cooldownSeconds(resendCooldownSeconds)
                    .expiresInMinutes(otpTtlMinutes)
                    .build();
        }

        User user = userOpt.get();
        userRepository.acquireAdvisoryXactLock(user.getId().getMostSignificantBits());
        Instant now = Instant.now();
        Optional<EmailVerificationOtp> latestActiveOpt =
                otpRepository.findTopByEmailAndUsedAtIsNullAndInvalidatedAtIsNullOrderByCreatedAtDesc(normalizedEmail);
        if (latestActiveOpt.isPresent() && resendCooldownSeconds > 0) {
            Instant earliestResend = latestActiveOpt.get().getCreatedAt().plusSeconds(resendCooldownSeconds);
            if (now.isBefore(earliestResend)) {
                long remaining = Math.max(1L, Duration.between(now, earliestResend).getSeconds() + 1L);
                throw new RateLimitExceededException(
                        "Vui lòng chờ " + remaining + " giây trước khi yêu cầu gửi lại mã OTP.",
                        remaining
                );
            }
        }

        rateLimiter.checkAndConsume("otp-resend:" + normalizedEmail, RATE_LIMIT_MAX_RESEND, RATE_LIMIT_WINDOW);

        issueAndSendInitialOtp(user);

        return OtpActionResponse.builder()
                .message("Nếu email tồn tại và chưa xác thực, mã OTP mới đã được gửi.")
                .status(user.getStatus())
                .isVerified(false)
                .cooldownSeconds(resendCooldownSeconds)
                .expiresInMinutes(otpTtlMinutes)
                .build();
    }

    @Transactional(noRollbackFor = {OtpInvalidException.class, RateLimitExceededException.class})
    public OtpActionResponse verifyOtp(VerifyEmailOtpRequest request) {
        if (request == null || request.getEmail() == null || request.getEmail().isBlank()
                || request.getOtp() == null || request.getOtp().isBlank()) {
            throw new AuthValidationException("Email and 6-digit OTP are required");
        }

        String normalizedEmail = AuthService.normalizeEmail(request.getEmail());
        String submittedOtp = request.getOtp().trim();
        rateLimiter.checkAndConsume("otp-verify:" + normalizedEmail, RATE_LIMIT_MAX_VERIFY, RATE_LIMIT_WINDOW);

        User user = userRepository.findByEmail(normalizedEmail)
                .filter(u -> u.getDeletedAt() == null)
                .orElseThrow(() -> new OtpInvalidException("Mã xác thực OTP không hợp lệ hoặc đã hết hạn."));

        if ("suspended".equalsIgnoreCase(user.getStatus())) {
            throw new AccountSuspendedException("Account has been suspended");
        }

        Optional<EmailVerificationOtp> activeOpt =
                otpRepository.findTopByEmailAndUsedAtIsNullAndInvalidatedAtIsNullOrderByCreatedAtDesc(normalizedEmail);

        String submittedHash = sha256Hex(submittedOtp);
        if (activeOpt.isEmpty()) {
            Optional<EmailVerificationOtp> latestAny = otpRepository.findTopByEmailOrderByCreatedAtDesc(normalizedEmail);
            if (latestAny.isPresent()
                    && latestAny.get().getUsedAt() != null
                    && latestAny.get().getOtpHash() != null
                    && MessageDigest.isEqual(
                            submittedHash.getBytes(StandardCharsets.UTF_8),
                            latestAny.get().getOtpHash().getBytes(StandardCharsets.UTF_8))) {
                throw new OtpAlreadyUsedException("Mã xác thực OTP này đã được sử dụng. Vui lòng yêu cầu mã mới.");
            }
            throw new OtpInvalidException("Mã xác thực OTP không hợp lệ hoặc đã bị thay thế.");
        }

        EmailVerificationOtp otpRecord = activeOpt.get();
        Instant now = Instant.now();

        if (otpRecord.getExpiresAt().isBefore(now) || otpRecord.getExpiresAt().equals(now)) {
            throw new OtpExpiredException("Mã xác thực OTP đã hết hạn. Vui lòng yêu cầu gửi lại mã mới.");
        }

        boolean matches = MessageDigest.isEqual(
                submittedHash.getBytes(StandardCharsets.UTF_8),
                otpRecord.getOtpHash().getBytes(StandardCharsets.UTF_8)
        );

        if (!matches) {
            otpRepository.incrementAttemptAndInvalidateIfMax(otpRecord.getId(), maxAttempts, now);
            EmailVerificationOtp refreshed = otpRepository.findById(otpRecord.getId()).orElse(null);
            int nextAttempts = refreshed != null && refreshed.getAttemptCount() != null
                    ? refreshed.getAttemptCount()
                    : (otpRecord.getAttemptCount() != null ? otpRecord.getAttemptCount() : 0) + 1;
            boolean exhausted = (refreshed != null && refreshed.getInvalidatedAt() != null) || nextAttempts >= maxAttempts;
            if (exhausted) {
                throw new RateLimitExceededException(
                        "Bạn đã nhập sai OTP quá số lần cho phép. Vui lòng yêu cầu mã mới.",
                        resendCooldownSeconds
                );
            }
            throw new OtpInvalidException("Mã xác thực OTP không hợp lệ. Vui lòng kiểm tra lại 6 chữ số.");
        }

        // Atomic single-use consumption prevents concurrent double-verification race
        int consumed = otpRepository.consumeOtpAtomically(otpRecord.getId(), now);
        if (consumed != 1) {
            throw new OtpAlreadyUsedException("Mã xác thực OTP này đã được sử dụng.");
        }

        user.setIsVerified(true);
        user.setStatus("active");
        user.setUpdatedAt(now);
        userRepository.saveAndFlush(user);

        log.info("Verified email OTP for user {}", user.getId());

        return OtpActionResponse.builder()
                .message("Xác thực địa chỉ email thành công.")
                .status(user.getStatus())
                .isVerified(true)
                .verifiedAt(now)
                .build();
    }

    private void sendOtpAfterCommit(String toEmail, String fullName, String rawOtp) {
        Runnable task = () -> {
            try {
                mailSender.sendVerificationOtp(toEmail, fullName, rawOtp, otpTtlMinutes);
            } catch (RuntimeException ex) {
                log.error("Failed to send verification OTP email [cause={}]", ex.getClass().getSimpleName());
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

    private String generateSixDigitOtp() {
        int code = secureRandom.nextInt(1_000_000);
        return String.format("%06d", code);
    }

    public static String sha256Hex(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hashed = digest.digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hashed);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 algorithm not available", ex);
        }
    }
}
