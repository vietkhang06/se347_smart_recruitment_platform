package com.matchajob.mail;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.mail.MailException;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.util.UriComponentsBuilder;

import jakarta.mail.MessagingException;
import jakarta.mail.internet.InternetAddress;
import java.net.URI;

@Service
public class AccountMailService {
    private static final Logger log = LoggerFactory.getLogger(AccountMailService.class);
    private final ObjectProvider<JavaMailSender> senders;
    private final ApplicationEventPublisher events;
    private final boolean enabled;
    private final String from;
    private final String origin;
    private final int maxAttempts;

    public AccountMailService(ObjectProvider<JavaMailSender> senders, ApplicationEventPublisher events,
            @Value("${matchajob.mail.enabled:false}") boolean enabled,
            @Value("${matchajob.mail.from:no-reply@matchajob.test}") String from,
            @Value("${matchajob.mail.frontend-base-url:http://localhost:5173}") String origin,
            @Value("${matchajob.mail.max-attempts:3}") int maxAttempts) {
        this.senders=senders; this.events=events; this.enabled=enabled; this.from=from;
        URI uri=URI.create(origin);
        if (!java.util.List.of("http","https").contains(uri.getScheme()) || uri.getHost()==null || uri.getUserInfo()!=null || uri.getQuery()!=null || uri.getFragment()!=null)
            throw new IllegalArgumentException("Mail frontend base URL must be a trusted HTTP(S) URL");
        this.origin=origin.replaceAll("/+$", "");
        this.maxAttempts=Math.max(1,Math.min(3,maxAttempts));
        try {
            if (from==null || from.contains("\r") || from.contains("\n")) throw new MessagingException();
            new InternetAddress(from,true).validate();
        } catch (MessagingException e) { throw new IllegalArgumentException("Invalid account mail sender"); }
        if (enabled) configuredSender();
    }

    /** Business owner publishes this event inside the token/account transaction. */
    public void sendAfterCommit(AccountMail request) {
        if (!TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Account mail requires an active transaction");
        events.publishEvent(request);
    }

    @TransactionalEventListener(phase=TransactionPhase.AFTER_COMMIT, fallbackExecution=false)
    public void onCommitted(AccountMail request) {
        try { deliver(request); }
        catch (RuntimeException e) {
            // The account is already committed; delivery failure must not turn its response into HTTP 500.
            log.warn("Account mail delivery failed after commit: errorType={}",e.getClass().getSimpleName());
        }
    }

    /** Explicit delivery for callers already outside a business transaction. */
    public Receipt send(AccountMail request) {
        if (TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Publish account mail with sendAfterCommit inside a transaction");
        return deliver(request);
    }

    private Receipt deliver(AccountMail request) {
        JavaMailSender sender=configuredSender();
        try {
            new InternetAddress(request.recipient(),true).validate();
            if (request.value()==null || request.value().isBlank() || request.ttlMinutes()<1 || request.ttlMinutes()>1440)
                throw new IllegalArgumentException("Invalid account mail payload");
            for(int attempt=1;attempt<=maxAttempts;attempt++) {
                var message=sender.createMimeMessage();
                var helper=new MimeMessageHelper(message,false,"UTF-8");
                helper.setFrom(from);
                helper.setTo(request.recipient());
                boolean reset=request.purpose()==Purpose.PASSWORD_RESET;
                helper.setSubject(reset?"MatchaJob — Đặt lại mật khẩu":"MatchaJob — Xác thực email");
                String url=UriComponentsBuilder.fromUriString(origin).path(reset?"/reset-password":"/verify-email")
                        .queryParam("email","{email}").queryParam(reset?"token":"code","{value}")
                        .encode().buildAndExpand(java.util.Map.of("email",request.recipient(),"value",request.value())).toUriString();
                helper.setText((reset?"Mở liên kết để đặt lại mật khẩu:\n":"Mã xác thực email của bạn: "+request.value()+"\nLiên kết xác thực:\n")
                        +url+"\nHiệu lực: "+request.ttlMinutes()+" phút. Nếu không yêu cầu, hãy bỏ qua email này.",false);
                try {
                    sender.send(message);
                    log.info("Account mail accepted by SMTP: messageId={}, attempt={}",message.getMessageID(),attempt);
                    return new Receipt(message.getMessageID(),attempt,"SMTP_ACCEPTED");
                } catch(MailException e) {
                    log.warn("Account mail SMTP attempt failed: attempt={}, errorType={}",attempt,e.getClass().getSimpleName());
                    if (!retryable(e)) throw new IllegalStateException("Account mail delivery failed permanently");
                    if(attempt==maxAttempts) throw new IllegalStateException("Account mail delivery failed after bounded retry");
                    try { Thread.sleep(100L*attempt); }
                    catch(InterruptedException interrupted) { Thread.currentThread().interrupt(); throw new IllegalStateException("Account mail delivery interrupted"); }
                }
            }
        } catch(MessagingException e) { throw new IllegalArgumentException("Invalid account mail address/configuration"); }
        throw new IllegalStateException("Account mail delivery failed");
    }

    private JavaMailSender configuredSender() {
        JavaMailSender sender=senders.getIfAvailable();
        if (!enabled || sender==null || sender instanceof JavaMailSenderImpl smtp && (smtp.getHost()==null || smtp.getHost().isBlank()))
            throw new IllegalStateException("Account mail is not configured");
        return sender;
    }

    private boolean retryable(MailException error) {
        if (!(error instanceof MailSendException send)) return false;
        if (!send.getFailedMessages().isEmpty())
            return send.getFailedMessages().values().stream().allMatch(this::connectionFailure);
        return connectionFailure(error);
    }

    private boolean connectionFailure(Throwable error) {
        for (Throwable cause=error;cause!=null;cause=cause.getCause()) {
            if (cause instanceof jakarta.mail.SendFailedException || cause instanceof jakarta.mail.AuthenticationFailedException) return false;
            if (cause instanceof java.net.SocketException || cause instanceof java.net.SocketTimeoutException) return true;
        }
        return false;
    }
    public enum Purpose { EMAIL_VERIFICATION, PASSWORD_RESET }
    public record AccountMail(Purpose purpose,String recipient,String value,int ttlMinutes) {
        public AccountMail { if(purpose==null || recipient==null || recipient.contains("\r") || recipient.contains("\n")) throw new IllegalArgumentException("Invalid account mail payload"); }
        @Override public String toString() { return "AccountMail[purpose="+purpose+", redacted]"; }
    }
    public record Receipt(String messageId,int attempts,String status) {}
}
