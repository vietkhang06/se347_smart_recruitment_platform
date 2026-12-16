package com.matchajob.auth.google;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.auth.dto.GoogleAuthRequest;
import com.matchajob.auth.dto.LoginResponse;
import com.matchajob.auth.exception.AccountSuspendedException;
import com.matchajob.auth.exception.GoogleAuthException;
import com.matchajob.auth.exception.GoogleEmailCollisionException;
import com.matchajob.auth.exception.InvalidRegistrationRoleException;
import com.matchajob.security.AuthRateLimiter;
import com.matchajob.security.JwtTokenProvider;
import com.matchajob.security.SecurityProfileValidator;
import com.matchajob.user.model.CandidateProfile;
import com.matchajob.user.model.User;
import com.matchajob.user.repository.CandidateProfileRepository;
import com.matchajob.user.repository.UserRepository;
import com.sun.net.httpserver.HttpServer;
import io.jsonwebtoken.Jwts;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.interfaces.RSAPublicKey;
import java.time.Instant;
import java.util.Base64;
import java.util.Date;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class GoogleAuthServiceTest {

    @Mock
    private GoogleIdentityVerifier identityVerifier;

    @Mock
    private UserRepository userRepository;

    @Mock
    private CandidateProfileRepository candidateProfileRepository;

    private GoogleOAuthProperties properties;
    private JwtTokenProvider jwtTokenProvider;
    private PasswordEncoder passwordEncoder;
    private GoogleAuthService service;

    @BeforeEach
    void setUp() {
        properties = new GoogleOAuthProperties();
        properties.setEnabled(true);
        properties.setClientId("test-google-client.apps.googleusercontent.com");
        properties.setAllowVerifiedEmailLink(false);

        jwtTokenProvider = new JwtTokenProvider(SecurityProfileValidator.DEFAULT_DEV_JWT_SECRET, 3600000L);
        passwordEncoder = new BCryptPasswordEncoder(4);
        service = new GoogleAuthService(
                properties,
                identityVerifier,
                userRepository,
                candidateProfileRepository,
                passwordEncoder,
                jwtTokenProvider,
                new AuthRateLimiter()
        );
    }

    @Test
    @DisplayName("1. New Google user creates User + CandidateProfile atomically and rejects ADMIN role payload")
    void authenticate_newUserAndRoleGuard() {
        GoogleAuthRequest adminReq = new GoogleAuthRequest();
        adminReq.setIdToken("valid-id-token");
        adminReq.setRole("ADMIN");

        when(identityVerifier.verifyIdToken("valid-id-token", null))
                .thenReturn(new GoogleIdentityVerifier.GoogleIdentity("sub-123", "newuser@gmail.com", true, "Nguyen Google", null, null));

        assertThatThrownBy(() -> service.authenticate(adminReq))
                .isInstanceOf(InvalidRegistrationRoleException.class);

        GoogleAuthRequest candReq = new GoogleAuthRequest();
        candReq.setIdToken("valid-id-token");
        candReq.setRole("CANDIDATE");

        when(userRepository.findByGoogleSub("sub-123")).thenReturn(Optional.empty());
        when(userRepository.findByEmail("newuser@gmail.com")).thenReturn(Optional.empty());
        when(userRepository.saveAndFlush(any(User.class))).thenAnswer(inv -> {
            User u = inv.getArgument(0);
            u.setId(UUID.randomUUID());
            return u;
        });
        when(candidateProfileRepository.saveAndFlush(any(CandidateProfile.class))).thenAnswer(inv -> inv.getArgument(0));

        LoginResponse resp = service.authenticate(candReq);
        assertThat(resp.getAccessToken()).isNotBlank();
        assertThat(resp.getUser().getFullName()).isEqualTo("Nguyen Google");
        assertThat(resp.getUser().getRole()).isEqualTo("CANDIDATE");
        verify(candidateProfileRepository).saveAndFlush(any(CandidateProfile.class));
    }

    @Test
    @DisplayName("2. Returning Google user by google_sub logs in without duplicate user; suspended user -> 403")
    void authenticate_returningUserAndSuspended() {
        UUID userId = UUID.randomUUID();
        User existing = User.builder()
                .id(userId)
                .email("cand@gmail.com")
                .fullName("Existing Google")
                .role("candidate")
                .status("active")
                .isVerified(true)
                .googleSub("sub-999")
                .tokenVersion(0)
                .build();

        GoogleAuthRequest req = new GoogleAuthRequest();
        req.setIdToken("tok");

        when(identityVerifier.verifyIdToken("tok", null))
                .thenReturn(new GoogleIdentityVerifier.GoogleIdentity("sub-999", "cand@gmail.com", true, "Existing Google", null, null));
        when(userRepository.findByGoogleSub("sub-999")).thenReturn(Optional.of(existing));
        when(userRepository.saveAndFlush(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        LoginResponse resp = service.authenticate(req);
        assertThat(resp.getUser().getId()).isEqualTo(userId);
        verify(candidateProfileRepository, never()).saveAndFlush(any());

        existing.setStatus("suspended");
        assertThatThrownBy(() -> service.authenticate(req))
                .isInstanceOf(AccountSuspendedException.class);
    }

    @Test
    @DisplayName("3. Email collision with unlinked local user throws 409 GoogleEmailCollisionException")
    void authenticate_emailCollision_throws409() {
        User localUser = User.builder()
                .id(UUID.randomUUID())
                .email("local@matchajob.vn")
                .role("candidate")
                .status("active")
                .isVerified(true)
                .googleSub(null)
                .authProvider("local")
                .build();

        GoogleAuthRequest req = new GoogleAuthRequest();
        req.setIdToken("tok");

        when(identityVerifier.verifyIdToken("tok", null))
                .thenReturn(new GoogleIdentityVerifier.GoogleIdentity("sub-new", "local@matchajob.vn", true, "Local User", null, null));
        when(userRepository.findByGoogleSub("sub-new")).thenReturn(Optional.empty());
        when(userRepository.findByEmail("local@matchajob.vn")).thenReturn(Optional.of(localUser));

        assertThatThrownBy(() -> service.authenticate(req))
                .isInstanceOf(GoogleEmailCollisionException.class);
    }

    @Test
    @DisplayName("4. JwksGoogleIdentityVerifier validates RS256 JWKS signature, iss, aud, exp, and nonce")
    void jwksVerifier_validatesSignatureIssAudExpNonce() throws Exception {
        KeyPairGenerator kpg = KeyPairGenerator.getInstance("RSA");
        kpg.initialize(2048);
        KeyPair kp = kpg.generateKeyPair();
        RSAPublicKey pub = (RSAPublicKey) kp.getPublic();

        String n = Base64.getUrlEncoder().withoutPadding().encodeToString(pub.getModulus().toByteArray());
        String e = Base64.getUrlEncoder().withoutPadding().encodeToString(pub.getPublicExponent().toByteArray());
        String jwksJson = "{\"keys\":[{\"kty\":\"RSA\",\"kid\":\"kid-1\",\"n\":\"" + n + "\",\"e\":\"" + e + "\"}]}";

        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/jwks", exchange -> {
            byte[] bytes = jwksJson.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(bytes);
            }
        });
        server.start();

        try {
            GoogleOAuthProperties jwksProps = new GoogleOAuthProperties();
            jwksProps.setClientId("client-abc");
            jwksProps.setJwksUri("http://127.0.0.1:" + server.getAddress().getPort() + "/jwks");
            JwksGoogleIdentityVerifier verifier = new JwksGoogleIdentityVerifier(jwksProps, new ObjectMapper());

            String validToken = Jwts.builder()
                    .header().keyId("kid-1").and()
                    .issuer("https://accounts.google.com")
                    .audience().add("client-abc").and()
                    .subject("google-sub-1")
                    .claim("email", "oidc@gmail.com")
                    .claim("email_verified", true)
                    .claim("name", "OIDC User")
                    .claim("nonce", "nonce-xyz")
                    .issuedAt(Date.from(Instant.now()))
                    .expiration(Date.from(Instant.now().plusSeconds(300)))
                    .signWith(kp.getPrivate(), Jwts.SIG.RS256)
                    .compact();

            GoogleIdentityVerifier.GoogleIdentity identity = verifier.verifyIdToken(validToken, "nonce-xyz");
            assertThat(identity.sub()).isEqualTo("google-sub-1");
            assertThat(identity.email()).isEqualTo("oidc@gmail.com");

            assertThatThrownBy(() -> verifier.verifyIdToken(validToken, "wrong-nonce"))
                    .isInstanceOf(GoogleAuthException.class);

            String wrongAudToken = Jwts.builder()
                    .header().keyId("kid-1").and()
                    .issuer("https://accounts.google.com")
                    .audience().add("other-client").and()
                    .subject("google-sub-1")
                    .claim("email", "oidc@gmail.com")
                    .claim("email_verified", true)
                    .expiration(Date.from(Instant.now().plusSeconds(300)))
                    .signWith(kp.getPrivate(), Jwts.SIG.RS256)
                    .compact();
            assertThatThrownBy(() -> verifier.verifyIdToken(wrongAudToken, null))
                    .isInstanceOf(GoogleAuthException.class);
        } finally {
            server.stop(0);
        }
    }

    @Test
    @DisplayName("5. Concurrent first-login DataIntegrityViolationException falls back to existing google_sub user cleanly")
    void authenticate_concurrentFirstLogin_resolvesWithout500() {
        UUID userId = UUID.randomUUID();
        User createdByConcurrent = User.builder()
                .id(userId)
                .email("race@gmail.com")
                .fullName("Race User")
                .role("candidate")
                .status("active")
                .isVerified(true)
                .googleSub("sub-race")
                .tokenVersion(0)
                .build();

        GoogleAuthRequest req = new GoogleAuthRequest();
        req.setIdToken("tok-race");

        when(identityVerifier.verifyIdToken("tok-race", null))
                .thenReturn(new GoogleIdentityVerifier.GoogleIdentity("sub-race", "race@gmail.com", true, "Race User", null, null));
        when(userRepository.findByGoogleSub("sub-race"))
                .thenReturn(Optional.empty())
                .thenReturn(Optional.of(createdByConcurrent));
        when(userRepository.findByEmail("race@gmail.com")).thenReturn(Optional.empty());
        when(userRepository.saveAndFlush(any(User.class))).thenThrow(new DataIntegrityViolationException("duplicate key"));

        LoginResponse resp = service.authenticate(req, "127.0.0.1");
        assertThat(resp.getUser().getId()).isEqualTo(userId);
        assertThat(resp.getAccessToken()).isNotBlank();
    }
}
