package com.matchajob.auth.controller;

import com.matchajob.auth.dto.*;
import com.matchajob.auth.service.PasswordManagementService;
import com.matchajob.security.AuthRateLimiter;
import com.matchajob.security.SecurityUtils;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@Tag(name = "Password Management", description = "Forgot password, reset password, and authenticated change password endpoints")
@RestController
@RequiredArgsConstructor
public class PasswordManagementController {

    private final PasswordManagementService passwordManagementService;
    private final AuthRateLimiter rateLimiter;

    @Operation(
            summary = "Request password reset link",
            description = "Issues a single-use time-limited reset token for the account if present. Always returns a generic 200 response."
    )
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Recovery request accepted"),
            @ApiResponse(responseCode = "400", description = "Invalid email format")
    })
    @PostMapping("/v1/auth/forgot-password")
    public ResponseEntity<ForgotPasswordResponse> forgotPassword(@Valid @RequestBody ForgotPasswordRequest request) {
        return ResponseEntity.ok(passwordManagementService.requestPasswordReset(request));
    }

    @Operation(
            summary = "Confirm password reset with token",
            description = "Validates the single-use reset token and sets a new BCrypt-hashed password."
    )
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Password reset successfully"),
            @ApiResponse(responseCode = "400", description = "Validation error"),
            @ApiResponse(responseCode = "410", description = "Reset token invalid, already used, or expired")
    })
    @PostMapping("/v1/auth/reset-password")
    public ResponseEntity<PasswordActionResponse> resetPassword(
            @Valid @RequestBody ResetPasswordRequest request,
            HttpServletRequest httpRequest
    ) {
        String clientIp = rateLimiter.extractClientIp(httpRequest);
        return ResponseEntity.ok(passwordManagementService.resetPassword(request, clientIp));
    }

    @Operation(
            summary = "Change current authenticated user password",
            description = "Verifies current password and updates password for the logged-in user.",
            security = @SecurityRequirement(name = "BearerAuth")
    )
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Password changed successfully"),
            @ApiResponse(responseCode = "400", description = "Incorrect current password or invalid new password"),
            @ApiResponse(responseCode = "401", description = "Authentication required")
    })
    @PostMapping("/v1/users/me/change-password")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<PasswordActionResponse> changePassword(
            Authentication authentication,
            @Valid @RequestBody ChangePasswordRequest request
    ) {
        UUID userId = SecurityUtils.extractUserId(authentication);
        return ResponseEntity.ok(passwordManagementService.changePassword(userId, request));
    }
}
