package com.matchajob.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.MatchaJobApplication;
import com.matchajob.auth.google.GoogleOAuthProperties;
import com.matchajob.user.model.User;
import com.matchajob.user.repository.CandidateProfileRepository;
import com.matchajob.user.repository.UserRepository;
import com.sun.net.httpserver.HttpServer;
import io.jsonwebtoken.Jwts;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.interfaces.RSAPublicKey;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(classes = MatchaJobApplication.class)
@AutoConfigureMockMvc
@ActiveProfiles("test")
@DisplayName("P7-13: Google OAuth/OIDC Backend Verification & Account Linking IT")
class GoogleOAuthIT {

    private static final String TEST_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
    private static final String TEST_KID = "test-google-kid-1";

    private static HttpServer mockGoogleServer;
    private static KeyPair rsaKeyPair;
    private static KeyPair foreignKeyPair;
    private static volatile String nextTokenEndpointIdToken = "";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private GoogleOAuthProperties googleProps;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private CandidateProfileRepository candidateProfileRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JdbcClient jdbcClient;

    @Autowired
    private AuthRateLimiter rateLimiter;

    private String emailPrefix;

    @BeforeAll
    static void startMockGoogleServer() throws Exception {
        KeyPairGenerator gen = KeyPairGenerator.getInstance("RSA");
        gen.initialize(2048);
        rsaKeyPair = gen.generateKeyPair();
        foreignKeyPair = gen.generateKeyPair();

        RSAPublicKey pub = (RSAPublicKey) rsaKeyPair.getPublic();
        String n = Base64.getUrlEncoder().withoutPadding().encodeToString(pub.getModulus().toByteArray());
        String e = Base64.getUrlEncoder().withoutPadding().encodeToString(pub.getPublicExponent().toByteArray());
        String jwksJson = "{\"keys\":[{\"kty\":\"RSA\",\"alg\":\"RS256\",\"use\":\"sig\",\"kid\":\""
                + TEST_KID + "\",\"n\":\"" + n + "\",\"e\":\"" + e + "\"}]}";

        mockGoogleServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        mockGoogleServer.createContext("/jwks", exchange -> {
            byte[] bytes = jwksJson.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(bytes);
            }
        });
        mockGoogleServer.createContext("/token", exchange -> {
            String resp = "{\"id_token\":\"" + nextTokenEndpointIdToken + "\",\"token_type\":\"Bearer\"}";
            byte[] bytes = resp.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(bytes);
            }
        });
        mockGoogleServer.start();
    }

    @AfterAll
    static void stopMockGoogleServer() {
        if (mockGoogleServer != null) {
            mockGoogleServer.stop(0);
        }
    }

    @BeforeEach
    void setUp() {
        rateLimiter.reset();
        emailPrefix = "google.p7." + UUID.randomUUID().toString().substring(0, 8);
        int port = mockGoogleServer.getAddress().getPort();
        googleProps.setEnabled(true);
        googleProps.setClientId(TEST_CLIENT_ID);
        googleProps.setClientSecret("test-client-secret");
        googleProps.setJwksUri("http://127.0.0.1:" + port + "/jwks");
        googleProps.setTokenUri("http://127.0.0.1:" + port + "/token");
        googleProps.setAllowVerifiedEmailLink(false);
    }

    @AfterEach
    void tearDown() {
        googleProps.setEnabled(false);
        jdbcClient.sql("DELETE FROM users WHERE email LIKE ?")
                .param(emailPrefix + "%")
                .update();
        rateLimiter.reset();
    }

    private String signIdToken(
            KeyPair keyPair,
            String sub,
            String email,
            boolean emailVerified,
            String name,
            String issuer,
            String audience,
            String nonce,
            Instant exp
    ) {
        return Jwts.builder()
                .header().keyId(TEST_KID).and()
                .subject(sub)
                .issuer(issuer)
                .audience().add(audience).and()
                .issuedAt(Date.from(Instant.now()))
                .expiration(Date.from(exp))
                .claim("email", email)
                .claim("email_verified", emailVerified)
                .claim("name", name)
                .claim("nonce", nonce)
                .signWith(keyPair.getPrivate(), Jwts.SIG.RS256)
                .compact();
    }

    @Test
    @DisplayName("1. New Google candidate creates User + CandidateProfile atomically, persists name, and returns on GET /me")
    void googleAuth_newCandidateAndReturningUser_succeeds() throws Exception {
        String email = emailPrefix + ".cand@gmail.com";
        String sub = "google-sub-" + UUID.randomUUID();
        String idToken = signIdToken(
                rsaKeyPair, sub, email, true, "Nguyen Google Candidate",
                "https://accounts.google.com", TEST_CLIENT_ID, "nonce-123", Instant.now().plusSeconds(300)
        );
        nextTokenEndpointIdToken = idToken;

        String loginJson = mockMvc.perform(post("/v1/auth/google")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "code", "mock-candidate-code",
                                "code_verifier", "mock-candidate-pkce-verifier",
                                "redirect_uri", "http://localhost:5173/auth/google/callback",
                                "state", "mock-candidate-state",
                                "nonce", "nonce-123",
                                "role", "CANDIDATE"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.access_token").isNotEmpty())
                .andExpect(jsonPath("$.user.role").value("CANDIDATE"))
                .andExpect(jsonPath("$.user.full_name").value("Nguyen Google Candidate"))
                .andReturn().getResponse().getContentAsString();

        JsonNode loginNode = objectMapper.readTree(loginJson);
        String jwt = loginNode.get("access_token").asText();
        UUID userId = UUID.fromString(loginNode.get("user").get("id").asText());

        // CandidateProfile created atomically
        assertThat(candidateProfileRepository.findByUserId(userId)).isPresent();

        // GET /v1/users/me persists full_name after reload
        mockMvc.perform(get("/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + jwt))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.full_name").value("Nguyen Google Candidate"))
                .andExpect(jsonPath("$.role").value("CANDIDATE"))
                .andExpect(jsonPath("$.is_verified").value(true));

        // Returning login with same google_sub reuses same user
        String secondJson = mockMvc.perform(post("/v1/auth/google")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "id_token", idToken,
                                "nonce", "nonce-123",
                                "role", "EMPLOYER",
                                "full_name", "Changed Name"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.role").value("CANDIDATE"))
                .andExpect(jsonPath("$.user.full_name").value("Nguyen Google Candidate"))
                .andReturn().getResponse().getContentAsString();
        UUID secondUserId = UUID.fromString(objectMapper.readTree(secondJson).get("user").get("id").asText());
        assertThat(secondUserId).isEqualTo(userId);
    }

    @Test
    @DisplayName("2. PKCE authorization code exchange provisions EMPLOYER user without CandidateProfile")
    void googleAuth_pkceCodeExchangeEmployer_succeeds() throws Exception {
        String email = emailPrefix + ".emp@gmail.com";
        String sub = "google-sub-" + UUID.randomUUID();
        nextTokenEndpointIdToken = signIdToken(
                rsaKeyPair, sub, email, true, "Tran Google Employer",
                "accounts.google.com", TEST_CLIENT_ID, null, Instant.now().plusSeconds(300)
        );

        String resp = mockMvc.perform(post("/v1/auth/google")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "code", "mock-auth-code",
                                "code_verifier", "mock-pkce-verifier-1234567890",
                                "redirect_uri", "http://localhost:5173/auth/google/callback",
                                "state", "csrf-state-xyz",
                                "role", "EMPLOYER"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.user.role").value("EMPLOYER"))
                .andExpect(jsonPath("$.user.full_name").value("Tran Google Employer"))
                .andReturn().getResponse().getContentAsString();

        JsonNode login = objectMapper.readTree(resp);
        UUID userId = UUID.fromString(login.get("user").get("id").asText());
        assertThat(candidateProfileRepository.findByUserId(userId)).isEmpty();
        mockMvc.perform(get("/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + login.get("access_token").asText()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.full_name").value("Tran Google Employer"))
                .andExpect(jsonPath("$.role").value("EMPLOYER"))
                .andExpect(jsonPath("$.is_verified").value(true));
    }

    @Test
    @DisplayName("3. Email collision with existing local account returns 409 GOOGLE_EMAIL_COLLISION")
    void googleAuth_emailCollision_returns409() throws Exception {
        String email = emailPrefix + ".collision@gmail.com";
        User existing = userRepository.saveAndFlush(User.builder()
                .email(email)
                .passwordHash(passwordEncoder.encode("LocalPass#2026!"))
                .fullName("Existing Local User")
                .role("candidate")
                .status("active")
                .isVerified(true)
                .authProvider("local")
                .createdAt(Instant.now())
                .updatedAt(Instant.now())
                .build());

        String sub = "google-sub-" + UUID.randomUUID();
        String idToken = signIdToken(
                rsaKeyPair, sub, email, true, "Google QA User",
                "https://accounts.google.com", TEST_CLIENT_ID, null, Instant.now().plusSeconds(300)
        );

        mockMvc.perform(post("/v1/auth/google")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("id_token", idToken))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("GOOGLE_EMAIL_COLLISION"))
                .andExpect(jsonPath("$.access_token").doesNotExist());
        User unchanged = userRepository.findByEmail(email).orElseThrow();
        assertThat(unchanged.getId()).isEqualTo(existing.getId());
        assertThat(unchanged.getFullName()).isEqualTo("Existing Local User");
        assertThat(unchanged.getRole()).isEqualTo("candidate");
        assertThat(unchanged.getAuthProvider()).isEqualTo("local");
        assertThat(unchanged.getGoogleSub()).isNull();
        assertThat(userRepository.findByGoogleSub(sub)).isEmpty();
    }

    @Test
    @DisplayName("4. Invalid signature, expired, wrong audience, unverified email, and ADMIN role are rejected")
    void googleAuth_invalidTokensAndAdminRole_rejected() throws Exception {
        String email = emailPrefix + ".bad@gmail.com";
        String sub = "google-sub-" + UUID.randomUUID();

        // Foreign signature -> 401
        String badSig = signIdToken(
                foreignKeyPair, sub, email, true, "Bad Sig",
                "https://accounts.google.com", TEST_CLIENT_ID, null, Instant.now().plusSeconds(300)
        );
        mockMvc.perform(post("/v1/auth/google")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("id_token", badSig))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("GOOGLE_AUTH_FAILED"));

        // Expired -> 401
        String expired = signIdToken(
                rsaKeyPair, sub, email, true, "Expired",
                "https://accounts.google.com", TEST_CLIENT_ID, null, Instant.now().minusSeconds(60)
        );
        mockMvc.perform(post("/v1/auth/google")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("id_token", expired))))
                .andExpect(status().isUnauthorized());

        // Wrong audience -> 401
        String wrongAud = signIdToken(
                rsaKeyPair, sub, email, true, "Wrong Aud",
                "https://accounts.google.com", "wrong-client-id", null, Instant.now().plusSeconds(300)
        );
        mockMvc.perform(post("/v1/auth/google")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("id_token", wrongAud))))
                .andExpect(status().isUnauthorized());

        // Unverified email -> 401
        String unverified = signIdToken(
                rsaKeyPair, sub, email, false, "Unverified",
                "https://accounts.google.com", TEST_CLIENT_ID, null, Instant.now().plusSeconds(300)
        );
        mockMvc.perform(post("/v1/auth/google")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("id_token", unverified))))
                .andExpect(status().isUnauthorized());

        // Privileged role=ADMIN -> 400 INVALID_REGISTRATION_ROLE
        String validToken = signIdToken(
                rsaKeyPair, sub, email, true, "Valid",
                "https://accounts.google.com", TEST_CLIENT_ID, null, Instant.now().plusSeconds(300)
        );
        mockMvc.perform(post("/v1/auth/google")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("id_token", validToken, "role", "ADMIN"))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_REGISTRATION_ROLE"));
    }
}
