package com.matchajob.auth.controller;

import com.matchajob.auth.dto.GoogleAuthRequest;
import com.matchajob.auth.dto.LoginResponse;
import com.matchajob.auth.google.GoogleAuthService;
import com.matchajob.security.AuthRateLimiter;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Google OAuth/OIDC", description = "Backend verification of Google ID tokens / PKCE authorization codes")
@RestController
@RequestMapping("/v1/auth")
@RequiredArgsConstructor
public class GoogleAuthController {

    private final GoogleAuthService googleAuthService;
    private final AuthRateLimiter rateLimiter;

    @Operation(
            summary = "Authenticate with Google OIDC",
            description = "Verifies Google ID token (or exchanges PKCE code), resolves/provisions user + profile atomically, and issues MatchaJob JWT."
    )
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Authenticated successfully"),
            @ApiResponse(responseCode = "400", description = "Invalid role or validation error"),
            @ApiResponse(responseCode = "401", description = "Invalid, expired, or unverified Google token"),
            @ApiResponse(responseCode = "403", description = "Account suspended"),
            @ApiResponse(responseCode = "409", description = "Email collision with existing local/admin account")
    })
    @PostMapping("/google")
    public ResponseEntity<LoginResponse> googleAuth(
            @Valid @RequestBody GoogleAuthRequest request,
            HttpServletRequest httpRequest
    ) {
        String clientIp = rateLimiter.extractClientIp(httpRequest);
        return ResponseEntity.ok(googleAuthService.authenticate(request, clientIp));
    }
}
