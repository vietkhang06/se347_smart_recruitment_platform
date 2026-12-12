package com.matchajob.mail;

import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

@Slf4j
@Service
@ConditionalOnProperty(prefix = "app.mail", name = "enabled", havingValue = "false", matchIfMissing = true)
public class NoopAuthMailSender implements AuthMailSender {

    @Override
    public void sendVerificationOtp(String toEmail, String fullName, String otpCode, int ttlMinutes) {
        log.info("Auth mail delivery skipped [purpose=EMAIL_VERIFICATION_OTP, smtpEnabled=false]");
    }

    @Override
    public void sendPasswordReset(String toEmail, String fullName, String resetLink, int ttlMinutes) {
        log.info("Auth mail delivery skipped [purpose=PASSWORD_RESET, smtpEnabled=false]");
    }
}
