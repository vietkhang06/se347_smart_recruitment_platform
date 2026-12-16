package com.matchajob.auth.google;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.auth.exception.GoogleAuthException;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.spec.RSAPublicKeySpec;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

@Slf4j
@Component
public class JwksGoogleIdentityVerifier implements GoogleIdentityVerifier {

    private static final Set<String> VALID_ISSUERS = Set.of(
            "https://accounts.google.com",
            "accounts.google.com"
    );
    private static final long JWKS_CACHE_TTL_SECONDS = 300L;

    private final GoogleOAuthProperties properties;
    private final ObjectMapper objectMapper;
    private final RestClient restClient;
    private final ConcurrentHashMap<String, PublicKey> keyCache = new ConcurrentHashMap<>();
    private volatile Instant lastJwksRefresh = Instant.EPOCH;

    public JwksGoogleIdentityVerifier(GoogleOAuthProperties properties, ObjectMapper objectMapper) {
        this.properties = properties;
        this.objectMapper = objectMapper;
        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(5_000);
        requestFactory.setReadTimeout(5_000);
        this.restClient = RestClient.builder().requestFactory(requestFactory).build();
    }

    @Override
    public GoogleIdentity verifyIdToken(String idToken, String expectedNonce) {
        if (idToken == null || idToken.isBlank()) {
            throw new GoogleAuthException("Google ID token is missing");
        }
        if (properties.getClientId() == null || properties.getClientId().isBlank()) {
            throw new GoogleAuthException("Google OAuth client ID is not configured");
        }

        String[] parts = idToken.trim().split("\\.");
        if (parts.length != 3) {
            throw new GoogleAuthException("Malformed Google ID token");
        }

        String kid = extractKid(parts[0]);
        PublicKey publicKey = resolveKey(kid);

        Claims claims;
        try {
            claims = Jwts.parser()
                    .verifyWith(publicKey)
                    .build()
                    .parseSignedClaims(idToken.trim())
                    .getPayload();
        } catch (JwtException | IllegalArgumentException ex) {
            throw new GoogleAuthException("Invalid or expired Google ID token");
        }

        String issuer = claims.getIssuer();
        if (issuer == null || !VALID_ISSUERS.contains(issuer)) {
            throw new GoogleAuthException("Google ID token issuer is invalid");
        }
        if (claims.getExpiration() == null) {
            throw new GoogleAuthException("Google ID token is missing required expiration claim");
        }

        Set<String> audiences = claims.getAudience();
        if (audiences == null || !audiences.contains(properties.getClientId().trim())) {
            throw new GoogleAuthException("Google ID token audience does not match configured client");
        }

        String sub = claims.getSubject();
        String email = claims.get("email", String.class);
        Boolean emailVerified = claims.get("email_verified", Boolean.class);
        String name = claims.get("name", String.class);
        String picture = claims.get("picture", String.class);
        String tokenNonce = claims.get("nonce", String.class);

        if (sub == null || sub.isBlank() || email == null || email.isBlank()) {
            throw new GoogleAuthException("Google ID token is missing required subject or email claims");
        }
        if (!Boolean.TRUE.equals(emailVerified)) {
            throw new GoogleAuthException("Google account email is not verified");
        }
        if (expectedNonce != null && !expectedNonce.isBlank() && !expectedNonce.equals(tokenNonce)) {
            throw new GoogleAuthException("Google ID token nonce mismatch");
        }

        return new GoogleIdentity(sub.trim(), email.trim(), true, name, picture, tokenNonce);
    }

    @Override
    public String exchangeCodeForIdToken(String code, String codeVerifier, String redirectUri) {
        if (code == null || code.isBlank()) {
            throw new GoogleAuthException("Authorization code is required");
        }
        if (codeVerifier == null || codeVerifier.isBlank()) {
            throw new GoogleAuthException("PKCE code_verifier is required for authorization code exchange");
        }
        if (properties.getClientId() == null || properties.getClientId().isBlank()
                || properties.getClientSecret() == null || properties.getClientSecret().isBlank()) {
            throw new GoogleAuthException("Google OAuth client credentials are not configured");
        }

        String effectiveRedirect = (redirectUri != null && !redirectUri.isBlank())
                ? redirectUri.trim()
                : properties.getRedirectUri();
        if (!isAllowedRedirectUri(effectiveRedirect)) {
            throw new GoogleAuthException("Google OAuth redirect_uri is not in configured allowlist");
        }

        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("grant_type", "authorization_code");
        form.add("code", code.trim());
        form.add("code_verifier", codeVerifier.trim());
        form.add("client_id", properties.getClientId().trim());
        form.add("client_secret", properties.getClientSecret().trim());
        form.add("redirect_uri", effectiveRedirect);

        try {
            String responseBody = restClient.post()
                    .uri(properties.getTokenUri())
                    .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                    .body(form)
                    .retrieve()
                    .body(String.class);

            JsonNode root = objectMapper.readTree(responseBody);
            String idToken = root.path("id_token").asText(null);
            if (idToken == null || idToken.isBlank()) {
                throw new GoogleAuthException("Google token endpoint did not return an id_token");
            }
            return idToken;
        } catch (GoogleAuthException ex) {
            throw ex;
        } catch (Exception ex) {
            log.warn("Google OAuth code exchange failed: {}", ex.getClass().getSimpleName());
            throw new GoogleAuthException("Unable to exchange Google authorization code");
        }
    }

    private boolean isAllowedRedirectUri(String candidate) {
        if (candidate == null || candidate.isBlank()) {
            return false;
        }
        if (properties.getRedirectUri() != null && candidate.equals(properties.getRedirectUri().trim())) {
            return true;
        }
        String extra = properties.getAllowedRedirectUris();
        if (extra == null || extra.isBlank()) {
            return false;
        }
        for (String item : extra.split(",")) {
            if (candidate.equals(item.trim())) {
                return true;
            }
        }
        return false;
    }

    private String extractKid(String encodedHeader) {
        try {
            byte[] decoded = Base64.getUrlDecoder().decode(encodedHeader);
            JsonNode header = objectMapper.readTree(new String(decoded, StandardCharsets.UTF_8));
            String kid = header.path("kid").asText(null);
            if (kid == null || kid.isBlank()) {
                throw new GoogleAuthException("Google ID token header missing kid");
            }
            return kid;
        } catch (GoogleAuthException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new GoogleAuthException("Invalid Google ID token header");
        }
    }

    private PublicKey resolveKey(String kid) {
        PublicKey cached = keyCache.get(kid);
        if (cached != null && Instant.now().isBefore(lastJwksRefresh.plusSeconds(JWKS_CACHE_TTL_SECONDS))) {
            return cached;
        }
        refreshJwks();
        PublicKey refreshed = keyCache.get(kid);
        if (refreshed == null) {
            throw new GoogleAuthException("Google signing key not found for kid");
        }
        return refreshed;
    }

    private synchronized void refreshJwks() {
        try {
            String body = restClient.get()
                    .uri(properties.getJwksUri())
                    .retrieve()
                    .body(String.class);
            JsonNode root = objectMapper.readTree(body);
            JsonNode keys = root.path("keys");
            if (!keys.isArray()) {
                throw new GoogleAuthException("Invalid Google JWKS payload");
            }
            Map<String, PublicKey> fresh = new ConcurrentHashMap<>();
            KeyFactory keyFactory = KeyFactory.getInstance("RSA");
            for (JsonNode keyNode : keys) {
                if (!"RSA".equalsIgnoreCase(keyNode.path("kty").asText())) {
                    continue;
                }
                String kid = keyNode.path("kid").asText(null);
                String n = keyNode.path("n").asText(null);
                String e = keyNode.path("e").asText(null);
                if (kid != null && n != null && e != null) {
                    BigInteger modulus = new BigInteger(1, Base64.getUrlDecoder().decode(n));
                    BigInteger exponent = new BigInteger(1, Base64.getUrlDecoder().decode(e));
                    fresh.put(kid, keyFactory.generatePublic(new RSAPublicKeySpec(modulus, exponent)));
                }
            }
            keyCache.clear();
            keyCache.putAll(fresh);
            lastJwksRefresh = Instant.now();
        } catch (GoogleAuthException ex) {
            throw ex;
        } catch (Exception ex) {
            log.warn("Failed to refresh Google JWKS keys: {}", ex.getClass().getSimpleName());
            throw new GoogleAuthException("Unable to load Google JWKS keys");
        }
    }
}
