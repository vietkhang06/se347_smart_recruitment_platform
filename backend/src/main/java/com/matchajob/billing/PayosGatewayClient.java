package com.matchajob.billing;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Map;
import java.util.TreeMap;

@Component
public class PayosGatewayClient {
    private final PayosProperties properties;
    private final RestClient restClient;

    @Autowired
    public PayosGatewayClient(PayosProperties properties) {
        this(properties, RestClient.builder());
    }

    PayosGatewayClient(PayosProperties properties, RestClient.Builder builder) {
        this.properties = properties;
        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(Duration.ofSeconds(3));
        requestFactory.setReadTimeout(Duration.ofSeconds(8));
        this.restClient = builder.baseUrl(properties.getBaseUrl())
                .requestFactory(requestFactory)
                .build();
    }

    public CheckoutLink createPaymentLink(long orderCode, long amount, String description) {
        requireConfigured();

        String signature = hmacSha256(
                "amount=" + amount
                        + "&cancelUrl=" + properties.getCancelUrl()
                        + "&description=" + description
                        + "&orderCode=" + orderCode
                        + "&returnUrl=" + properties.getReturnUrl(),
                properties.getChecksumKey());

        Map<String, Object> request = Map.of(
                "orderCode", orderCode,
                "amount", amount,
                "description", description,
                "cancelUrl", properties.getCancelUrl(),
                "returnUrl", properties.getReturnUrl(),
                "signature", signature);

        JsonNode response;
        try {
            response = restClient.post()
                    .uri("/v2/payment-requests")
                    .headers(headers -> {
                        headers.set("x-client-id", properties.getClientId());
                        headers.set("x-api-key", properties.getApiKey());
                        headers.setContentType(MediaType.APPLICATION_JSON);
                    })
                    .body(request)
                    .retrieve()
                    .body(JsonNode.class);
        } catch (RestClientException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Payment provider is unavailable.", exception);
        }

        JsonNode data = verifiedResponseData(response);
        String checkoutUrl = data.path("checkoutUrl").asText("");
        String paymentLinkId = data.path("paymentLinkId").asText("");
        if (checkoutUrl.isBlank() || paymentLinkId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Payment provider returned an incomplete checkout link.");
        }
        return new CheckoutLink(checkoutUrl, paymentLinkId);
    }

    public PaymentSignal getPaymentLink(long orderCode) {
        requireConfigured();
        JsonNode response;
        try {
            response = restClient.get()
                    .uri("/v2/payment-requests/{orderCode}", orderCode)
                    .headers(headers -> {
                        headers.set("x-client-id", properties.getClientId());
                        headers.set("x-api-key", properties.getApiKey());
                    })
                    .retrieve()
                    .body(JsonNode.class);
        } catch (RestClientException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Payment provider is unavailable.", exception);
        }

        JsonNode data = verifiedResponseData(response);
        String status = data.path("status").asText("");
        long amount = "PAID".equalsIgnoreCase(status)
                ? data.path("amountPaid").asLong(data.path("amount").asLong())
                : data.path("amount").asLong();
        String reference = "";
        JsonNode transactions = data.path("transactions");
        if (transactions.isArray() && !transactions.isEmpty()) {
            reference = transactions.get(transactions.size() - 1).path("reference").asText("");
        }
        return new PaymentSignal(orderCode, amount, status, reference, data);
    }

    public PaymentSignal verifyWebhook(JsonNode envelope) {
        requireConfigured();
        if (envelope == null || !envelope.isObject()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid payment callback payload.");
        }
        JsonNode data = envelope.path("data");
        String suppliedSignature = envelope.path("signature").asText("");
        if (!data.isObject() || suppliedSignature.isBlank()
                || !isValidSignature(data, suppliedSignature)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid payment callback signature.");
        }
        long orderCode = data.path("orderCode").asLong(-1);
        long amount = data.path("amount").asLong(-1);
        String status = data.path("status").asText("");
        String code = data.path("code").asText("");
        if (status.isBlank()) {
            status = "00".equals(code) ? "PAID" : "FAILED";
        }
        String reference = data.path("reference").asText("");
        if (orderCode <= 0 || amount < 0 || status.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment callback data is incomplete.");
        }
        return new PaymentSignal(orderCode, amount, status, reference, data, code);
    }

    private JsonNode verifiedResponseData(JsonNode response) {
        if (response == null || !"00".equals(response.path("code").asText(""))) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Payment provider rejected the request.");
        }
        JsonNode data = response.path("data");
        String signature = response.path("signature").asText("");
        if (!data.isObject() || signature.isBlank() || !isValidSignature(data, signature)) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Payment provider response signature is invalid.");
        }
        return data;
    }

    private boolean isValidSignature(JsonNode data, String signature) {
        String normalized = signature == null ? "" : signature.trim().toLowerCase(java.util.Locale.ROOT);
        return MessageDigest.isEqual(
                hmacSha256(canonicalData(data), properties.getChecksumKey()).getBytes(StandardCharsets.US_ASCII),
                normalized.getBytes(StandardCharsets.US_ASCII));
    }

    private static String canonicalData(JsonNode data) {
        Map<String, String> values = new TreeMap<>();
        data.fields().forEachRemaining(entry -> {
            JsonNode value = entry.getValue();
            String text;
            if (value == null || value.isNull()) {
                text = "";
            } else if (value.isContainerNode()) {
                text = canonicalJson(value);
            } else {
                String raw = value.asText();
                text = ("null".equals(raw) || "undefined".equals(raw)) ? "" : raw;
            }
            values.put(entry.getKey(), text);
        });
        return values.entrySet().stream()
                .map(entry -> entry.getKey() + "=" + entry.getValue())
                .collect(java.util.stream.Collectors.joining("&"));
    }

    private static String canonicalJson(JsonNode value) {
        if (value.isObject()) {
            Map<String, JsonNode> fields = new TreeMap<>();
            value.fields().forEachRemaining(entry -> fields.put(entry.getKey(), entry.getValue()));
            return fields.entrySet().stream()
                    .map(entry -> com.fasterxml.jackson.databind.node.TextNode.valueOf(entry.getKey())
                            + ":" + canonicalJson(entry.getValue()))
                    .collect(java.util.stream.Collectors.joining(",", "{", "}"));
        }
        if (value.isArray()) {
            java.util.List<String> values = new java.util.ArrayList<>();
            value.forEach(item -> values.add(canonicalJson(item)));
            return "[" + String.join(",", values) + "]";
        }
        return value.toString();
    }

    private static String hmacSha256(String value, String key) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(value.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException exception) {
            throw new IllegalStateException("Unable to create payment signature.", exception);
        }
    }

    void requireConfigured() {
        if (!properties.isEnabled() || properties.getClientId().isBlank()
                || properties.getApiKey().isBlank() || properties.getChecksumKey().isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "PayOS sandbox is not configured.");
        }
    }

    public record CheckoutLink(String checkoutUrl, String paymentLinkId) {}

    public record PaymentSignal(long orderCode, long amount, String status, String reference, JsonNode payload,
                                String code) {
        public PaymentSignal(long orderCode, long amount, String status, String reference, JsonNode payload) {
            this(orderCode, amount, status, reference, payload, "");
        }
    }
}
