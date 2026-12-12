package com.matchajob.mail;

/**
 * Outbound authentication email abstraction (SMTP in real pipeline, No-op in isolated dev/test).
 * Implementations must NEVER log raw OTP codes, reset tokens, or SMTP credentials.
 */
public interface AuthMailSender {

    void sendVerificationOtp(String toEmail, String fullName, String otpCode, int ttlMinutes);

    void sendPasswordReset(String toEmail, String fullName, String resetLink, int ttlMinutes);
}
