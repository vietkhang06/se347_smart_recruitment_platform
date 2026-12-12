package com.matchajob.auth.service;

import com.matchajob.auth.dto.OtpActionResponse;
import com.matchajob.auth.dto.ResendOtpRequest;
import com.matchajob.auth.dto.VerifyEmailOtpRequest;
import com.matchajob.auth.exception.OtpAlreadyUsedException;
import com.matchajob.auth.exception.OtpExpiredException;
import com.matchajob.auth.exception.OtpInvalidException;
import com.matchajob.auth.exception.RateLimitExceededException;
import com.matchajob.auth.model.EmailVerificationOtp;
import com.matchajob.auth.repository.EmailVerificationOtpRepository;
import com.matchajob.mail.AuthMailSender;
import com.matchajob.security.AuthRateLimiter;
import com.matchajob.user.model.User;
import com.matchajob.user.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class EmailVerificationServiceTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private EmailVerificationOtpRepository otpRepository;

    @Mock
    private AuthMailSender mailSender;

    private AuthRateLimiter rateLimiter;
    private EmailVerificationService service;

    @BeforeEach
    void setUp() {
        rateLimiter = new AuthRateLimiter();
        service = new EmailVerificationService(userRepository, otpRepository, mailSender, rateLimiter, 10, 60, 5);
    }

    @Test
    @DisplayName("1. Issue OTP stores SHA-256 hash (not plaintext) and sends 6-digit code via AuthMailSender")
    void issueAndSendInitialOtp_storesHashAndSendsCode() {
        UUID userId = UUID.randomUUID();
        User user = User.builder()
                .id(userId)
                .email("cand@matchajob.vn")
                .fullName("Candidate One")
                .role("candidate")
                .status("pending_verification")
                .isVerified(false)
                .build();

        when(otpRepository.saveAndFlush(any(EmailVerificationOtp.class))).thenAnswer(inv -> inv.getArgument(0));

        service.issueAndSendInitialOtp(user);

        ArgumentCaptor<String> otpCaptor = ArgumentCaptor.forClass(String.class);
        verify(mailSender).sendVerificationOtp(eq("cand@matchajob.vn"), eq("Candidate One"), otpCaptor.capture(), eq(10));
        String rawOtp = otpCaptor.getValue();
        assertThat(rawOtp).matches("\\d{6}");

        ArgumentCaptor<EmailVerificationOtp> entityCaptor = ArgumentCaptor.forClass(EmailVerificationOtp.class);
        verify(otpRepository).invalidateActiveOtpsForUser(eq(userId), any(Instant.class));
        verify(otpRepository).saveAndFlush(entityCaptor.capture());
        assertThat(entityCaptor.getValue().getOtpHash()).isEqualTo(EmailVerificationService.sha256Hex(rawOtp));
        assertThat(entityCaptor.getValue().getOtpHash()).isNotEqualTo(rawOtp);
    }

    @Test
    @DisplayName("2. Verify OTP activates user once and rejects replay / concurrent consumption with 409")
    void verifyOtp_activatesOnceAndRejectsReplay() {
        UUID userId = UUID.randomUUID();
        UUID otpId = UUID.randomUUID();
        User user = User.builder()
                .id(userId)
                .email("cand@matchajob.vn")
                .role("candidate")
                .status("pending_verification")
                .isVerified(false)
                .build();

        String rawOtp = "123456";
        EmailVerificationOtp otp = EmailVerificationOtp.builder()
                .id(otpId)
                .userId(userId)
                .email("cand@matchajob.vn")
                .otpHash(EmailVerificationService.sha256Hex(rawOtp))
                .expiresAt(Instant.now().plus(5, ChronoUnit.MINUTES))
                .attemptCount(0)
                .createdAt(Instant.now().minus(1, ChronoUnit.MINUTES))
                .build();

        when(userRepository.findByEmail("cand@matchajob.vn")).thenReturn(Optional.of(user));
        when(otpRepository.findTopByEmailAndUsedAtIsNullAndInvalidatedAtIsNullOrderByCreatedAtDesc("cand@matchajob.vn"))
                .thenReturn(Optional.of(otp));
        when(otpRepository.consumeOtpAtomically(eq(otpId), any(Instant.class)))
                .thenReturn(1)
                .thenReturn(0);
        when(userRepository.saveAndFlush(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        OtpActionResponse ok = service.verifyOtp(new VerifyEmailOtpRequest("cand@matchajob.vn", rawOtp));
        assertThat(ok.getIsVerified()).isTrue();
        assertThat(ok.getStatus()).isEqualTo("active");
        assertThat(user.getIsVerified()).isTrue();

        assertThatThrownBy(() -> service.verifyOtp(new VerifyEmailOtpRequest("cand@matchajob.vn", rawOtp)))
                .isInstanceOf(OtpAlreadyUsedException.class);
    }

    @Test
    @DisplayName("3. Wrong OTP -> 400 OtpInvalidException; expired OTP -> 410 OtpExpiredException")
    void verifyOtp_wrongAndExpiredCases() {
        UUID userId = UUID.randomUUID();
        UUID otpId = UUID.randomUUID();
        User user = User.builder()
                .id(userId)
                .email("cand@matchajob.vn")
                .role("candidate")
                .status("pending_verification")
                .isVerified(false)
                .build();

        EmailVerificationOtp activeOtp = EmailVerificationOtp.builder()
                .id(otpId)
                .userId(userId)
                .email("cand@matchajob.vn")
                .otpHash(EmailVerificationService.sha256Hex("654321"))
                .expiresAt(Instant.now().plus(5, ChronoUnit.MINUTES))
                .attemptCount(0)
                .createdAt(Instant.now())
                .build();

        when(userRepository.findByEmail("cand@matchajob.vn")).thenReturn(Optional.of(user));
        when(otpRepository.findTopByEmailAndUsedAtIsNullAndInvalidatedAtIsNullOrderByCreatedAtDesc("cand@matchajob.vn"))
                .thenReturn(Optional.of(activeOtp));

        assertThatThrownBy(() -> service.verifyOtp(new VerifyEmailOtpRequest("cand@matchajob.vn", "000000")))
                .isInstanceOf(OtpInvalidException.class);
        verify(otpRepository).incrementAttemptCount(otpId);

        EmailVerificationOtp expiredOtp = EmailVerificationOtp.builder()
                .id(UUID.randomUUID())
                .userId(userId)
                .email("cand@matchajob.vn")
                .otpHash(EmailVerificationService.sha256Hex("654321"))
                .expiresAt(Instant.now().minus(1, ChronoUnit.MINUTES))
                .attemptCount(0)
                .createdAt(Instant.now().minus(15, ChronoUnit.MINUTES))
                .build();
        when(otpRepository.findTopByEmailAndUsedAtIsNullAndInvalidatedAtIsNullOrderByCreatedAtDesc("cand@matchajob.vn"))
                .thenReturn(Optional.of(expiredOtp));

        assertThatThrownBy(() -> service.verifyOtp(new VerifyEmailOtpRequest("cand@matchajob.vn", "654321")))
                .isInstanceOf(OtpExpiredException.class);
    }

    @Test
    @DisplayName("4. Resend OTP enforces cooldown (429) and invalidates old OTP when allowed")
    void resendOtp_enforcesCooldownAndInvalidatesOld() {
        UUID userId = UUID.randomUUID();
        User user = User.builder()
                .id(userId)
                .email("cand@matchajob.vn")
                .fullName("Cand")
                .role("candidate")
                .status("pending_verification")
                .isVerified(false)
                .build();

        EmailVerificationOtp recentOtp = EmailVerificationOtp.builder()
                .id(UUID.randomUUID())
                .userId(userId)
                .email("cand@matchajob.vn")
                .createdAt(Instant.now().minusSeconds(10))
                .expiresAt(Instant.now().plus(9, ChronoUnit.MINUTES))
                .build();

        when(userRepository.findByEmail("cand@matchajob.vn")).thenReturn(Optional.of(user));
        when(otpRepository.findTopByEmailAndUsedAtIsNullAndInvalidatedAtIsNullOrderByCreatedAtDesc("cand@matchajob.vn"))
                .thenReturn(Optional.of(recentOtp));

        assertThatThrownBy(() -> service.resendOtp(new ResendOtpRequest("cand@matchajob.vn")))
                .isInstanceOf(RateLimitExceededException.class);

        EmailVerificationOtp oldOtp = EmailVerificationOtp.builder()
                .id(UUID.randomUUID())
                .userId(userId)
                .email("cand@matchajob.vn")
                .createdAt(Instant.now().minusSeconds(120))
                .expiresAt(Instant.now().plus(8, ChronoUnit.MINUTES))
                .build();
        when(otpRepository.findTopByEmailAndUsedAtIsNullAndInvalidatedAtIsNullOrderByCreatedAtDesc("cand@matchajob.vn"))
                .thenReturn(Optional.of(oldOtp));
        when(otpRepository.saveAndFlush(any(EmailVerificationOtp.class))).thenAnswer(inv -> inv.getArgument(0));

        OtpActionResponse resent = service.resendOtp(new ResendOtpRequest("cand@matchajob.vn"));
        assertThat(resent.getExpiresInMinutes()).isEqualTo(10);
        verify(otpRepository).invalidateActiveOtpsForUser(eq(userId), any(Instant.class));
        verify(mailSender).sendVerificationOtp(eq("cand@matchajob.vn"), eq("Cand"), anyString(), eq(10));
    }
}
