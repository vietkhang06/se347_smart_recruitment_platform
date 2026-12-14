package com.matchajob.mail;

import jakarta.mail.internet.MimeMessage;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;

@Slf4j
@Service
@ConditionalOnBean(JavaMailSender.class)
@ConditionalOnProperty(prefix = "app.mail", name = "enabled", havingValue = "true")
public class SmtpAuthMailSender implements AuthMailSender {

    private final JavaMailSender mailSender;
    private final String fromAddress;

    public SmtpAuthMailSender(
            JavaMailSender mailSender,
            @Value("${app.mail.from:no-reply@matchajob.local}") String fromAddress
    ) {
        this.mailSender = mailSender;
        this.fromAddress = fromAddress;
    }

    @Override
    public void sendVerificationOtp(String toEmail, String fullName, String otpCode, int ttlMinutes) {
        String subject = "[MatchaJob] Mã xác thực địa chỉ email của bạn";
        String body = """
                Xin chào %s,

                Mã xác thực OTP tài khoản MatchaJob của bạn là: %s
                Mã có hiệu lực trong %d phút và chỉ sử dụng được một lần.

                Nếu bạn không yêu cầu đăng ký tài khoản, vui lòng bỏ qua email này.
                """.formatted(safeName(fullName), otpCode, ttlMinutes);

        sendMimeText(toEmail, subject, body, "EMAIL_VERIFICATION_OTP");
    }

    @Override
    public void sendPasswordReset(String toEmail, String fullName, String resetLink, int ttlMinutes) {
        String subject = "[MatchaJob] Yêu cầu đặt lại mật khẩu";
        String body = """
                Xin chào %s,

                Bạn đã yêu cầu đặt lại mật khẩu cho tài khoản MatchaJob.
                Vui lòng mở liên kết dưới đây trong vòng %d phút (chỉ dùng một lần):

                %s

                Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này.
                """.formatted(safeName(fullName), ttlMinutes, resetLink);

        sendMimeText(toEmail, subject, body, "PASSWORD_RESET");
    }

    private void sendMimeText(String toEmail, String subject, String body, String purpose) {
        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(message, false, StandardCharsets.UTF_8.name());
            helper.setFrom(fromAddress);
            helper.setTo(toEmail);
            helper.setSubject(subject);
            helper.setText(body, false);
            mailSender.send(message);
            log.info("Dispatched SMTP auth email [purpose={}]", purpose);
        } catch (Exception ex) {
            log.error("Failed to dispatch SMTP auth email [purpose={}, error={}]", purpose, ex.getClass().getSimpleName());
            throw new IllegalStateException("Không thể gửi email xác thực qua SMTP lúc này.", ex);
        }
    }

    private String safeName(String fullName) {
        return (fullName == null || fullName.isBlank()) ? "bạn" : fullName.trim();
    }
}
