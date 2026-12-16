package com.matchajob.billing;

import com.fasterxml.jackson.databind.JsonNode;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/v1/billing/webhooks")
@RequiredArgsConstructor
public class PayosWebhookController {
    private final BillingService billingService;

    @PostMapping("/payos")
    public ResponseEntity<Map<String, Object>> receivePayosWebhook(@RequestBody JsonNode envelope) {
        billingService.processWebhook(envelope);
        return ResponseEntity.ok(Map.of(
                "code", "00",
                "desc", "success",
                "success", true,
                "data", Map.of()));
    }
}
