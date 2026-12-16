package com.matchajob.mail;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class AccountMailServiceTest {
    final AccountMailService.AccountMail request=new AccountMailService.AccountMail(AccountMailService.Purpose.PASSWORD_RESET,"qa@example.test","private-value",15);
    AccountMailService mail(JavaMailSender sender,boolean enabled,String from,String origin) {
        ObjectProvider<JavaMailSender> provider=mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(sender);
        return new AccountMailService(provider,event->{},enabled,from,origin,3);
    }
    JavaMailSenderImpl sender() {
        var sender=new JavaMailSenderImpl();sender.setHost("127.0.0.1");return sender;
    }
    @Test void afterCommitRequiresARealTransactionWithoutPublishingOrSending() {
        ObjectProvider<JavaMailSender> provider=mock(ObjectProvider.class);
        var events=mock(org.springframework.context.ApplicationEventPublisher.class);
        var mail=new AccountMailService(provider,events,false,"no-reply@example.test","https://example.test",3);
        var request=new AccountMailService.AccountMail(AccountMailService.Purpose.PASSWORD_RESET,"qa@example.test","private-value",15);
        assertThatThrownBy(()->mail.sendAfterCommit(request)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("active transaction");
        verifyNoInteractions(events);
    }
    @Test void rejectsInvalidSenderAndUntrustedFrontendOrigin() {
        for(String from:java.util.List.of("not-an-email","a@example.test\r\nBcc: b@example.test"))
            assertThatThrownBy(()->mail(null,false,from,"https://example.test")).isInstanceOf(IllegalArgumentException.class);
        for(String origin:java.util.List.of("javascript:alert(1)","https://user@example.test","https://example.test?next=evil","https://example.test/#fragment"))
            assertThatThrownBy(()->mail(null,false,"no-reply@example.test",origin)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void enabledMailRequiresAnExplicitHostAndSender() {
        assertThatThrownBy(()->mail(new JavaMailSenderImpl(),true,"no-reply@example.test","https://example.test"))
                .isInstanceOf(IllegalStateException.class).hasMessage("Account mail is not configured");
        assertThatThrownBy(()->mail(null,true,"no-reply@example.test","https://example.test"))
                .isInstanceOf(IllegalStateException.class);
    }
    @Test void realConnectionFailureRetriesAndReturnsRedactedError() {
        var sender=spy(sender());sender.setPort(1);
        sender.getJavaMailProperties().put("mail.smtp.connectiontimeout","200");
        var mail=mail(sender,true,"no-reply@example.test","https://example.test");
        assertThatThrownBy(()->mail.send(request)).isInstanceOf(IllegalStateException.class)
                .hasMessage("Account mail delivery failed after bounded retry");
        verify(sender,times(3)).send(any(jakarta.mail.internet.MimeMessage.class));
    }
    @Test void missingConfigAndHeaderInjectionAreRejected() {
        assertThatThrownBy(()->mail(null,false,"no-reply@example.test","https://example.test").send(request)).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(()->new AccountMailService.AccountMail(AccountMailService.Purpose.EMAIL_VERIFICATION,"a@example.test\r\nBcc: b@example.test","123",15))
                .isInstanceOf(IllegalArgumentException.class);
    }
    @Test void permanentMailFailuresAreNotRetried() {
        for(var failure:java.util.List.of(new org.springframework.mail.MailAuthenticationException("private error"),new org.springframework.mail.MailParseException("private error"),
                new org.springframework.mail.MailSendException("private error",new jakarta.mail.SendFailedException("private error")))) {
            var sender=spy(sender());doThrow(failure).when(sender).send(any(jakarta.mail.internet.MimeMessage.class));
            var mail=mail(sender,true,"no-reply@example.test","https://example.test");
            assertThatThrownBy(()->mail.send(request)).isInstanceOf(IllegalStateException.class).hasMessage("Account mail delivery failed permanently");
            verify(sender).send(any(jakarta.mail.internet.MimeMessage.class));
        }
    }
    @Test void transientSendFailureCanRecoverWithinBoundedRetry() {
        var sender=spy(sender());doThrow(new org.springframework.mail.MailSendException("private error",new java.net.SocketTimeoutException()))
                .doNothing().when(sender).send(any(jakarta.mail.internet.MimeMessage.class));
        assertThat(mail(sender,true,"no-reply@example.test","https://example.test").send(request).attempts()).isEqualTo(2);
    }
    @Test void listenerFailureCannotTurnACommittedAccountIntoARequestFailure() {
        var sender=spy(sender());doThrow(new org.springframework.mail.MailAuthenticationException("private error"))
                .when(sender).send(any(jakarta.mail.internet.MimeMessage.class));
        var mail=mail(sender,true,"no-reply@example.test","https://example.test");
        assertThatCode(()->mail.onCommitted(request)).doesNotThrowAnyException();
    }
}
