package com.matchajob.mail;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.mail.javamail.JavaMailSender;

/**
 * Provides a deterministic {@link AuthMailSender} bean regardless of whether
 * {@link JavaMailSender} auto-configuration is active.
 */
@Slf4j
@Configuration
public class AuthMailConfiguration {

    @Bean
    public AuthMailSender authMailSender(
            ObjectProvider<JavaMailSender> mailSenderProvider,
            @Value("${app.mail.enabled:false}") boolean enabled,
            @Value("${app.mail.from:no-reply@matchajob.local}") String fromAddress
    ) {
        if (enabled) {
            JavaMailSender javaMailSender = mailSenderProvider.getIfAvailable();
            if (javaMailSender != null) {
                return new SmtpAuthMailSender(javaMailSender, fromAddress);
            }
            log.warn("app.mail.enabled=true but no JavaMailSender bean is configured (missing SPRING_MAIL_HOST); falling back to NoopAuthMailSender");
        }
        return new NoopAuthMailSender();
    }
}
