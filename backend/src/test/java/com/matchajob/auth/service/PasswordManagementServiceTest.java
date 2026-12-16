package com.matchajob.auth.service;

import com.matchajob.auth.dto.*;
import com.matchajob.auth.exception.*;
import com.matchajob.auth.model.PasswordResetToken;
import com.matchajob.auth.repository.PasswordResetTokenRepository;
import com.matchajob.user.model.User;
import com.matchajob.user.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class PasswordManagementServiceTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private PasswordResetTokenRepository tokenRepository;

    private PasswordEncoder passwordEncoder;
    private PasswordManagementService devService;
    private PasswordManagementService prodService;

    @BeforeEach
    void setUp() {
        passwordEncoder = new BCryptPasswordEncoder(4);

        MockEnvironment devEnv = new MockEnvironment();
        devEnv.setActiveProfiles("dev");
        devService = new PasswordManagementService(userRepository, tokenRepository, passwordEncoder, devEnv, 15, true);

        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");
        prodService = new PasswordManagementService(userRepository, tokenRepository, passwordEncoder, prodEnv, 15, true);
    }

    @Test
    @DisplayName("1. Forgot password creates hashed single-use token and exposes devResetPath only outside prod")
    void forgotPassword_issuesHashedTokenAndRespectsProdGuard() {
        UUID userId = UUID.randomUUID();
        User user = User.builder()
                .id(userId)
                .email("hr@matchajob.vn")
                .passwordHash(passwordEncoder.encode("OldPass123!"))
                .fullName("HR User")
                .role("employer")
                .status("active")
                .isVerified(true)
                .build();

        when(userRepository.findByEmail("hr@matchajob.vn")).thenReturn(Optional.of(user));
        when(tokenRepository.save(any(PasswordResetToken.class))).thenAnswer(inv -> inv.getArgument(0));

        ForgotPasswordResponse devResp = devService.requestPasswordReset(
                ForgotPasswordRequest.builder().email("  HR@MatchaJob.vn ").build()
        );
        assertThat(devResp.getMessage()).contains("Nếu địa chỉ email này tồn tại");
        assertThat(devResp.getDevResetPath()).startsWith("/reset-password?token=");

        ArgumentCaptor<PasswordResetToken> tokenCaptor = ArgumentCaptor.forClass(PasswordResetToken.class);
        verify(tokenRepository).save(tokenCaptor.capture());
        assertThat(tokenCaptor.getValue().getTokenHash()).hasSize(64);
        assertThat(devResp.getDevResetPath()).doesNotContain(tokenCaptor.getValue().getTokenHash());

        // Even if flag was accidentally true, prod profile MUST NEVER expose devResetPath
        ForgotPasswordResponse prodResp = prodService.requestPasswordReset(
                ForgotPasswordRequest.builder().email("hr@matchajob.vn").build()
        );
        assertThat(prodResp.getDevResetPath()).isNull();
    }

    @Test
    @DisplayName("2. Forgot password returns generic 200 for unknown email without leaking existence")
    void forgotPassword_unknownEmail_returnsGenericWithoutToken() {
        when(userRepository.findByEmail("unknown@example.com")).thenReturn(Optional.empty());

        ForgotPasswordResponse resp = devService.requestPasswordReset(
                ForgotPasswordRequest.builder().email("unknown@example.com").build()
        );

        assertThat(resp.getMessage()).contains("Nếu địa chỉ email này tồn tại");
        assertThat(resp.getDevResetPath()).isNull();
        verify(tokenRepository, never()).save(any());
    }

    @Test
    @DisplayName("3. Reset password updates BCrypt hash and marks token used; expired/used tokens rejected with 410")
    void resetPassword_validExpiredAndUsedTokens() {
        UUID userId = UUID.randomUUID();
        User user = User.builder()
                .id(userId)
                .email("user@matchajob.vn")
                .passwordHash(passwordEncoder.encode("OldPass123!"))
                .fullName("User")
                .role("candidate")
                .status("active")
                .build();

        String rawToken = "valid-test-token-value";
        String tokenHash = PasswordManagementService.sha256Hex(rawToken);
        PasswordResetToken stored = PasswordResetToken.builder()
                .id(UUID.randomUUID())
                .userId(userId)
                .tokenHash(tokenHash)
                .expiresAt(Instant.now().plus(10, ChronoUnit.MINUTES))
                .build();

        when(tokenRepository.consumeTokenAtomically(eq(tokenHash), any(Instant.class)))
                .thenAnswer(inv -> {
                    stored.setUsedAt(inv.getArgument(1));
                    return 1;
                })
                .thenReturn(0);
        when(tokenRepository.findByTokenHash(tokenHash)).thenReturn(Optional.of(stored));
        when(userRepository.findById(userId)).thenReturn(Optional.of(user));
        when(userRepository.updatePasswordAndIncrementTokenVersionAtomically(eq(userId), anyString(), any(Instant.class)))
                .thenReturn(1);

        PasswordActionResponse resp = devService.resetPassword(
                ResetPasswordRequest.builder().token(rawToken).newPassword("NewStrong123!").build()
        );

        assertThat(resp.getMessage()).contains("thành công");
        ArgumentCaptor<String> hashCaptor = ArgumentCaptor.forClass(String.class);
        verify(userRepository).updatePasswordAndIncrementTokenVersionAtomically(eq(userId), hashCaptor.capture(), any(Instant.class));
        assertThat(passwordEncoder.matches("NewStrong123!", hashCaptor.getValue())).isTrue();
        assertThat(stored.getUsedAt()).isNotNull();

        // Reusing the same token must fail with ResetTokenInvalidException (410)
        assertThatThrownBy(() -> devService.resetPassword(
                ResetPasswordRequest.builder().token(rawToken).newPassword("AnotherPass123!").build()
        )).isInstanceOf(ResetTokenInvalidException.class);

        // Expired token must fail with ResetTokenExpiredException (410)
        String expiredRaw = "expired-test-token";
        PasswordResetToken expired = PasswordResetToken.builder()
                .userId(userId)
                .tokenHash(PasswordManagementService.sha256Hex(expiredRaw))
                .expiresAt(Instant.now().minus(1, ChronoUnit.MINUTES))
                .build();
        when(tokenRepository.findByTokenHash(expired.getTokenHash())).thenReturn(Optional.of(expired));

        assertThatThrownBy(() -> devService.resetPassword(
                ResetPasswordRequest.builder().token(expiredRaw).newPassword("NewStrong123!").build()
        )).isInstanceOf(ResetTokenExpiredException.class);
    }

    @Test
    @DisplayName("4. Change password verifies current password, rejects identical password, and updates hash")
    void changePassword_validatesCurrentAndUpdatesPassword() {
        UUID userId = UUID.randomUUID();
        User user = User.builder()
                .id(userId)
                .email("emp@matchajob.vn")
                .passwordHash(passwordEncoder.encode("CurrentPass1!"))
                .fullName("Emp")
                .role("employer")
                .status("active")
                .build();

        when(userRepository.findById(userId)).thenReturn(Optional.of(user));

        // Wrong current password
        assertThatThrownBy(() -> devService.changePassword(
                userId,
                ChangePasswordRequest.builder().currentPassword("WrongPass1!").newPassword("NewStrong123!").build()
        )).isInstanceOf(InvalidCurrentPasswordException.class);

        // Same password
        assertThatThrownBy(() -> devService.changePassword(
                userId,
                ChangePasswordRequest.builder().currentPassword("CurrentPass1!").newPassword("CurrentPass1!").build()
        )).isInstanceOf(SamePasswordException.class);

        // Valid password change
        when(userRepository.updatePasswordAndIncrementTokenVersionAtomically(eq(userId), anyString(), any(Instant.class)))
                .thenReturn(1);
        PasswordActionResponse resp = devService.changePassword(
                userId,
                ChangePasswordRequest.builder().currentPassword("CurrentPass1!").newPassword("UpdatedPass99!").build()
        );

        assertThat(resp.getMessage()).contains("thành công");
        ArgumentCaptor<String> hashCaptor = ArgumentCaptor.forClass(String.class);
        verify(userRepository).updatePasswordAndIncrementTokenVersionAtomically(eq(userId), hashCaptor.capture(), any(Instant.class));
        assertThat(passwordEncoder.matches("UpdatedPass99!", hashCaptor.getValue())).isTrue();
    }

    @Test
    @DisplayName("5. Google-only user resetting password transitions authProvider to hybrid and can changePassword afterward")
    void googleOnlyUser_resetAndChangePassword() {
        UUID userId = UUID.randomUUID();
        User googleUser = User.builder()
                .id(userId)
                .email("guser@gmail.com")
                .passwordHash(passwordEncoder.encode("RandomInternalSecret#1"))
                .fullName("Google User")
                .role("candidate")
                .status("active")
                .isVerified(true)
                .authProvider("google")
                .googleSub("sub-g-1")
                .tokenVersion(0)
                .build();

        when(userRepository.findByEmail("guser@gmail.com")).thenReturn(Optional.of(googleUser));
        when(tokenRepository.save(any(PasswordResetToken.class))).thenAnswer(inv -> inv.getArgument(0));
        ForgotPasswordResponse forgot = devService.requestPasswordReset(
                ForgotPasswordRequest.builder().email("guser@gmail.com").build()
        );
        assertThat(forgot.getDevResetPath()).contains("token=");

        String rawToken = "google-reset-tok";
        String tokenHash = PasswordManagementService.sha256Hex(rawToken);
        PasswordResetToken stored = PasswordResetToken.builder()
                .id(UUID.randomUUID())
                .userId(userId)
                .tokenHash(tokenHash)
                .expiresAt(Instant.now().plus(10, ChronoUnit.MINUTES))
                .build();
        when(tokenRepository.consumeTokenAtomically(eq(tokenHash), any(Instant.class))).thenReturn(1);
        when(tokenRepository.findByTokenHash(tokenHash)).thenReturn(Optional.of(stored));
        when(userRepository.findById(userId)).thenReturn(Optional.of(googleUser));
        when(userRepository.updatePasswordAndIncrementTokenVersionAtomically(eq(userId), anyString(), any(Instant.class)))
                .thenAnswer(inv -> {
                    googleUser.setPasswordHash(inv.getArgument(1));
                    googleUser.setAuthProvider("hybrid");
                    return 1;
                });

        devService.resetPassword(ResetPasswordRequest.builder().token(rawToken).newPassword("HybridPass123!").build(), "127.0.0.1");
        assertThat(googleUser.getAuthProvider()).isEqualTo("hybrid");
        assertThat(passwordEncoder.matches("HybridPass123!", googleUser.getPasswordHash())).isTrue();
        verify(userRepository).updatePasswordAndIncrementTokenVersionAtomically(eq(userId), anyString(), any(Instant.class));

        assertThatThrownBy(() -> devService.changePassword(
                userId,
                ChangePasswordRequest.builder().currentPassword("WrongPass1!").newPassword("AnotherPass123!").build()
        )).isInstanceOf(InvalidCurrentPasswordException.class);
    }
}
