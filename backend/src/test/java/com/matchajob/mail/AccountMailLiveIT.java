package com.matchajob.mail;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.MatchaJobApplication;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.support.TransactionTemplate;
import java.net.*;
import java.net.http.*;
import java.util.*;
import static org.assertj.core.api.Assertions.*;

@SpringBootTest(classes=MatchaJobApplication.class,properties={"spring.mail.host=127.0.0.1","spring.mail.port=${GK_SMTP_PORT:48525}","matchajob.mail.enabled=true","matchajob.mail.frontend-base-url=http://127.0.0.1:48573"})
@ActiveProfiles("test")
@EnabledIfEnvironmentVariable(named="GK_SMTP_LIVE",matches="true")
class AccountMailLiveIT {
    @Autowired AccountMailService mail;
    @Autowired TransactionTemplate transactions;
    @Autowired ObjectMapper json;
    AccountMailService.AccountMail request(AccountMailService.Purpose purpose) {
        return new AccountMailService.AccountMail(purpose,UUID.randomUUID()+"+qa@example.test","qa-test-value-"+UUID.randomUUID(),15);
    }
    JsonNode messages(String recipient) throws Exception {
        String query=URLEncoder.encode("to:"+recipient,java.nio.charset.StandardCharsets.UTF_8);
        return get("/api/v1/search?query="+query);
    }
    JsonNode get(String path) throws Exception {
        String base=System.getenv().getOrDefault("GK_MAILPIT_HTTP","http://127.0.0.1:48524");
        var response=HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create(base+path)).build(),HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(200);
        return json.readTree(response.body());
    }
    @Test void smtpAcceptsVerificationAndResetIntoRealInbox() throws Exception {
        for(var purpose:AccountMailService.Purpose.values()) {
            var request=request(purpose);var receipt=mail.send(request);
            assertThat(receipt.status()).isEqualTo("SMTP_ACCEPTED");
            assertThat(receipt.messageId()).isNotBlank();
            var inbox=messages(request.recipient()).path("messages");
            assertThat(inbox.size()).isEqualTo(1);
            var detail=get("/api/v1/message/"+inbox.get(0).path("ID").asText());
            String text=detail.path("Text").asText();
            assertThat(text.contains(request.value()) && text.contains("http://127.0.0.1:48573/") && text.contains("15 phút") && text.contains("%2Bqa%40example.test")).isTrue();
            assertThat(request.toString()).doesNotContain(request.value()).doesNotContain(request.recipient());
        }
    }
    @Test void sendsOnlyAfterCommitAndNeverOnRollback() throws Exception {
        var committed=request(AccountMailService.Purpose.EMAIL_VERIFICATION);
        transactions.executeWithoutResult(status->{
            mail.sendAfterCommit(committed);
            try { assertThat(messages(committed.recipient()).path("messages").size()).isZero(); }
            catch(Exception e) { throw new RuntimeException(e); }
            assertThatThrownBy(()->mail.send(committed)).isInstanceOf(IllegalStateException.class);
        });
        assertThat(messages(committed.recipient()).path("messages").size()).isEqualTo(1);
        var rolled=request(AccountMailService.Purpose.PASSWORD_RESET);
        transactions.executeWithoutResult(status->{mail.sendAfterCommit(rolled);status.setRollbackOnly();});
        assertThat(messages(rolled.recipient()).path("messages").size()).isZero();
    }
    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
    @Test void deliveryFailureAfterCommitKeepsTheAccountAndDoesNotEscapeCommit() {
        UUID id=UUID.randomUUID();
        try {
            assertThatCode(()->transactions.executeWithoutResult(status->{
                jdbc.update("INSERT INTO users(id,email,password_hash,full_name,role,status) VALUES (?,?,?,'Mail Failure Test','candidate','active')",id,id+"@example.test","synthetic");
                mail.sendAfterCommit(new AccountMailService.AccountMail(AccountMailService.Purpose.PASSWORD_RESET,id+"@example.test","private-value",0));
            })).doesNotThrowAnyException();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM users WHERE id=?",Integer.class,id)).isEqualTo(1);
        } finally { jdbc.update("DELETE FROM users WHERE id=?",id); }
    }
}
