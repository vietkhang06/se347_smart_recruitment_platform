package com.matchajob.billing;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class PayosGatewayClientTest {
    private static final String CHECKSUM_KEY = "local-test-checksum-key";
    private final ObjectMapper objectMapper = new ObjectMapper();
    private PayosGatewayClient client;

    @BeforeEach
    void setUp() {
        PayosProperties properties = new PayosProperties();
        properties.setEnabled(true);
        properties.setClientId("client-id");
        properties.setApiKey("api-key");
        properties.setChecksumKey(CHECKSUM_KEY);
        client = new PayosGatewayClient(properties, RestClient.builder());
    }

    @Test
    void verifiesSignedWebhookAndReturnsPaymentFields() throws Exception {
        String data = """
                {"reference":"txn-123","orderCode":700000000001,"code":"00","amount":1490000,
                 "desc":"success","paymentLinkId":"link-123"}
                """;
        String canonical = "amount=1490000&code=00&desc=success&orderCode=700000000001"
                + "&paymentLinkId=link-123&reference=txn-123";
        JsonNode envelope = objectMapper.readTree("""
                {"success":true,"data":%s,"signature":"%s"}
                """.formatted(data.trim(), sign(canonical)));

        PayosGatewayClient.PaymentSignal signal = client.verifyWebhook(envelope);

        assertThat(signal.orderCode()).isEqualTo(700000000001L);
        assertThat(signal.amount()).isEqualTo(1490000L);
        assertThat(signal.status()).isEqualTo("PAID");
        assertThat(signal.reference()).isEqualTo("txn-123");
    }

    @Test
    void rejectsWebhookWhenSignedFieldsWereChanged() throws Exception {
        JsonNode envelope = objectMapper.readTree("""
                {"data":{"status":"PAID","reference":"txn-123","orderCode":700000000001,"code":"00","amount":100},
                 "signature":"%s"}
                """.formatted(sign("amount=100&code=00&orderCode=700000000001&reference=txn-123&status=PAID")));
        ((com.fasterxml.jackson.databind.node.ObjectNode) envelope.path("data")).put("amount", 200);

        assertThatThrownBy(() -> client.verifyWebhook(envelope))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("Invalid payment callback signature");
    }

    private static String sign(String value) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(CHECKSUM_KEY.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return HexFormat.of().formatHex(mac.doFinal(value.getBytes(StandardCharsets.UTF_8)));
    }
}
