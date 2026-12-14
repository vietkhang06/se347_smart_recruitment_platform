package com.matchajob.auth.google;

import com.matchajob.auth.dto.GoogleAuthRequest;
import com.matchajob.auth.dto.LoginResponse;
import com.matchajob.auth.dto.UserSummaryDto;
import com.matchajob.auth.exception.*;
import com.matchajob.auth.service.AuthService;
import com.matchajob.security.AuthRateLimiter;
import com.matchajob.security.JwtTokenProvider;
import com.matchajob.user.model.CandidateProfile;
import com.matchajob.user.model.User;
import com.matchajob.user.repository.CandidateProfileRepository;
import com.matchajob.user.repository.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Locale;
import java.util.Optional;

@Slf4j
@Service
public class GoogleAuthService {

    private final GoogleOAuthProperties properties;
    private final GoogleIdentityVerifier identityVerifier;
    private final UserRepository userRepository;
    private final CandidateProfileRepository candidateProfileRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenProvider jwtTokenProvider;
    private final AuthRateLimiter rateLimiter;
    private final TransactionTemplate transactionTemplate;
    private final SecureRandom secureRandom = new SecureRandom();

    public GoogleAuthService(
            GoogleOAuthProperties properties,
            GoogleIdentityVerifier identityVerifier,
            UserRepository userRepository,
            CandidateProfileRepository candidateProfileRepository,
            PasswordEncoder passwordEncoder,
            JwtTokenProvider jwtTokenProvider,
            AuthRateLimiter rateLimiter
    ) {
        this(properties, identityVerifier, userRepository, candidateProfileRepository,
                passwordEncoder, jwtTokenProvider, rateLimiter, null);
    }

    @Autowired
    public GoogleAuthService(
            GoogleOAuthProperties properties,
            GoogleIdentityVerifier identityVerifier,
            UserRepository userRepository,
            CandidateProfileRepository candidateProfileRepository,
            PasswordEncoder passwordEncoder,
            JwtTokenProvider jwtTokenProvider,
            AuthRateLimiter rateLimiter,
            @Autowired(required = false) PlatformTransactionManager transactionManager
    ) {
        this.properties = properties;
        this.identityVerifier = identityVerifier;
        this.userRepository = userRepository;
        this.candidateProfileRepository = candidateProfileRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtTokenProvider = jwtTokenProvider;
        this.rateLimiter = rateLimiter;
        this.transactionTemplate = transactionManager != null ? new TransactionTemplate(transactionManager) : null;
    }

    public LoginResponse authenticate(GoogleAuthRequest request) {
        return authenticate(request, "unknown");
    }

    public LoginResponse authenticate(GoogleAuthRequest request, String clientIp) {
        if (!properties.isEnabled()) {
            throw new GoogleAuthException("Google OAuth/OIDC is not enabled on this server");
        }
        if (request == null) {
            throw new AuthValidationException("Request body cannot be null");
        }

        String normalizedIp = (clientIp != null && !clientIp.isBlank()) ? clientIp.trim() : "unknown";
        rateLimiter.checkAndConsume("google-auth:ip:" + normalizedIp, 20, Duration.ofMinutes(1));

        // External Google HTTP calls execute BEFORE opening a DB transaction
        String idToken = request.getIdToken();
        if ((idToken == null || idToken.isBlank()) && request.getCode() != null && !request.getCode().isBlank()) {
            idToken = identityVerifier.exchangeCodeForIdToken(
                    request.getCode(), request.getCodeVerifier(), request.getRedirectUri());
        }

        GoogleIdentityVerifier.GoogleIdentity identity = identityVerifier.verifyIdToken(idToken, request.getNonce());
        String normalizedEmail = AuthService.normalizeEmail(identity.email());
        String requestedRole = resolveRequestedRole(request.getRole());

        try {
            if (transactionTemplate != null) {
                return transactionTemplate.execute(status ->
                        resolveUserAndIssueJwt(identity, normalizedEmail, requestedRole, request.getFullName()));
            }
            return resolveUserAndIssueJwt(identity, normalizedEmail, requestedRole, request.getFullName());
        } catch (DataIntegrityViolationException ex) {
            User concurrent = userRepository.findByGoogleSub(identity.sub()).orElse(null);
            if (concurrent != null) {
                validateAccountActive(concurrent);
                return buildLoginResponse(concurrent);
            }
            throw new GoogleEmailCollisionException(
                    "An account with this email already exists. Please sign in with your existing credentials.");
        }
    }

    private LoginResponse resolveUserAndIssueJwt(
            GoogleIdentityVerifier.GoogleIdentity identity,
            String normalizedEmail,
            String requestedRole,
            String requestedFullName
    ) {
        Optional<User> bySub = userRepository.findByGoogleSub(identity.sub());
        User user;
        if (bySub.isPresent()) {
            user = bySub.get();
            validateAccountActive(user);
            user.setLastLoginAt(Instant.now());
            user = userRepository.saveAndFlush(user);
            log.info("Authenticated returning Google user {}", user.getId());
        } else {
            Optional<User> byEmail = userRepository.findByEmail(normalizedEmail);
            if (byEmail.isPresent()) {
                user = handleEmailCollision(byEmail.get(), identity);
            } else {
                user = createGoogleUser(identity, normalizedEmail, requestedRole, requestedFullName);
            }
        }
        return buildLoginResponse(user);
    }

    private LoginResponse buildLoginResponse(User user) {
        String roleUpper = user.getRole() != null ? user.getRole().toUpperCase(Locale.ROOT) : "CANDIDATE";
        int tokenVersion = user.getTokenVersion() != null ? user.getTokenVersion() : 0;
        String jwt = tokenVersion == 0
                ? jwtTokenProvider.generateToken(user.getId())
                : jwtTokenProvider.generateToken(user.getId(), tokenVersion);

        return LoginResponse.builder()
                .accessToken(jwt)
                .tokenType("Bearer")
                .expiresIn(jwtTokenProvider.getExpirationSeconds())
                .user(UserSummaryDto.builder()
                        .id(user.getId())
                        .email(user.getEmail())
                        .fullName(user.getFullName())
                        .role(roleUpper)
                        .build())
                .build();
    }

    private String resolveRequestedRole(String rawRole) {
        if (rawRole == null || rawRole.isBlank()) {
            return "candidate";
        }
        String upper = rawRole.trim().toUpperCase(Locale.ROOT);
        if (!"CANDIDATE".equals(upper) && !"EMPLOYER".equals(upper)) {
            throw new InvalidRegistrationRoleException(
                    "Only CANDIDATE and EMPLOYER roles are permitted for Google sign-in");
        }
        return upper.toLowerCase(Locale.ROOT);
    }

    private void validateAccountActive(User user) {
        if (user.getDeletedAt() != null) {
            throw new GoogleAuthException("Account has been deleted");
        }
        if ("suspended".equalsIgnoreCase(user.getStatus())) {
            throw new AccountSuspendedException("Account has been suspended");
        }
    }

    private User handleEmailCollision(User existing, GoogleIdentityVerifier.GoogleIdentity identity) {
        if (existing.getDeletedAt() != null) {
            throw new GoogleEmailCollisionException("Email belongs to a deleted account and cannot be linked.");
        }
        if ("suspended".equalsIgnoreCase(existing.getStatus())) {
            throw new AccountSuspendedException("Account has been suspended");
        }
        if ("admin".equalsIgnoreCase(existing.getRole())) {
            throw new GoogleEmailCollisionException("Administrative accounts cannot be linked via Google Sign-In.");
        }
        if (existing.getGoogleSub() != null && !existing.getGoogleSub().equals(identity.sub())) {
            throw new GoogleEmailCollisionException("Email is already linked to a different Google identity.");
        }
        if (!properties.isAllowVerifiedEmailLink() || !Boolean.TRUE.equals(existing.getIsVerified())) {
            throw new GoogleEmailCollisionException(
                    "An account with this email already exists. Please sign in with your existing credentials.");
        }

        existing.setGoogleSub(identity.sub());
        if ("local".equalsIgnoreCase(existing.getAuthProvider())) {
            existing.setAuthProvider("hybrid");
        }
        existing.setLastLoginAt(Instant.now());
        User saved = userRepository.saveAndFlush(existing);
        log.info("Linked verified local account {} to Google identity", saved.getId());
        return saved;
    }

    private User createGoogleUser(
            GoogleIdentityVerifier.GoogleIdentity identity,
            String normalizedEmail,
            String roleLower,
            String requestedFullName
    ) {
        String effectiveName = AuthService.resolveFullName(
                (requestedFullName != null && !requestedFullName.isBlank()) ? requestedFullName : identity.fullName(),
                normalizedEmail
        );

        byte[] randomSecret = new byte[32];
        secureRandom.nextBytes(randomSecret);
        String randomPasswordHash = passwordEncoder.encode(Base64.getEncoder().encodeToString(randomSecret));

        Instant now = Instant.now();
        User user = User.builder()
                .email(normalizedEmail)
                .passwordHash(randomPasswordHash)
                .fullName(effectiveName)
                .avatarUrl(identity.pictureUrl())
                .role(roleLower)
                .status("active")
                .isVerified(true)
                .googleSub(identity.sub())
                .authProvider("google")
                .tokenVersion(0)
                .timezone("Asia/Ho_Chi_Minh")
                .lastLoginAt(now)
                .createdAt(now)
                .updatedAt(now)
                .build();

        user = userRepository.saveAndFlush(user);

        if ("candidate".equalsIgnoreCase(roleLower)) {
            candidateProfileRepository.saveAndFlush(CandidateProfile.builder()
                    .userId(user.getId())
                    .createdAt(now)
                    .updatedAt(now)
                    .build());
        }

        log.info("Created new Google OIDC user [userId={}, role={}]", user.getId(), roleLower);
        return user;
    }
}
