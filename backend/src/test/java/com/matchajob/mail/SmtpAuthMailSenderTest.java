package com.matchajob.mail;

import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;

import java.util.Properties;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class SmtpAuthMailSenderTest {

    @Mock
    private JavaMailSender javaMailSender;

    private SmtpAuthMailSender smtpSender;

    @BeforeEach
    void setUp() {
        smtpSender = new SmtpAuthMailSender(javaMailSender, "no-reply@matchajob.vn");
    }

    @Test
    @DisplayName("1. Sends OTP verification email with expected subject and body")
    void sendVerificationOtp_dispatchesMimeMessage() throws Exception {
        MimeMessage mime = new MimeMessage(Session.getInstance(new Properties()));
        when(javaMailSender.createMimeMessage()).thenReturn(mime);

        smtpSender.sendVerificationOtp("user@matchajob.vn", "Phuc Khang", "849201", 10);

        verify(javaMailSender).send(mime);
        assertThat(mime.getSubject()).contains("MatchaJob");
        assertThat(String.valueOf(mime.getContent())).contains("849201").contains("10 phút");
    }

    @Test
    @DisplayName("2. Sends password reset email and propagates MailException cleanly")
    void sendPasswordReset_dispatchesAndPropagatesMailException() {
        MimeMessage mime = new MimeMessage(Session.getInstance(new Properties()));
        when(javaMailSender.createMimeMessage()).thenReturn(mime);

        smtpSender.sendPasswordReset("user@matchajob.vn", "Phuc Khang", "https://matchajob.vn/reset?token=abc", 15);
        verify(javaMailSender).send(mime);

        doThrow(new MailSendException("SMTP down")).when(javaMailSender).send(any(MimeMessage.class));
        assertThatThrownBy(() -> smtpSender.sendVerificationOtp("user@matchajob.vn", "Phuc Khang", "123456", 10))
                .isInstanceOf(IllegalStateException.class);
    }
}
