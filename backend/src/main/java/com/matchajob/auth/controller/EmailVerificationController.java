package com.matchajob.auth.controller;

import com.matchajob.auth.dto.OtpActionResponse;
import com.matchajob.auth.dto.ResendOtpRequest;
import com.matchajob.auth.dto.VerifyEmailOtpRequest;
import com.matchajob.auth.service.EmailVerificationService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Email Verification", description = "Verify and resend 6-digit email OTP codes")
@RestController
@RequestMapping("/v1/auth")
@RequiredArgsConstructor
public class EmailVerificationController {

    private final EmailVerificationService emailVerificationService;

    @Operation(summary = "Verify email OTP", description = "Validates the 6-digit OTP and activates the pending account atomically.")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "Email verified successfully"),
            @ApiResponse(responseCode = "400", description = "Invalid OTP or validation error"),
            @ApiResponse(responseCode = "409", description = "OTP already used"),
            @ApiResponse(responseCode = "410", description = "OTP expired"),
            @ApiResponse(responseCode = "429", description = "Too many attempts / rate limited")
    })
    @PostMapping("/verify-email")
    public ResponseEntity<OtpActionResponse> verifyEmail(@Valid @RequestBody VerifyEmailOtpRequest request) {
        return ResponseEntity.ok(emailVerificationService.verifyOtp(request));
    }

    @Operation(summary = "Resend email OTP", description = "Invalidates previous active OTPs and sends a fresh 6-digit code subject to cooldown and rate limits.")
    @ApiResponses({
            @ApiResponse(responseCode = "200", description = "OTP resend processed"),
            @ApiResponse(responseCode = "400", description = "Invalid email"),
            @ApiResponse(responseCode = "429", description = "Cooldown active or rate limit exceeded")
    })
    @PostMapping("/resend-otp")
    public ResponseEntity<OtpActionResponse> resendOtp(@Valid @RequestBody ResendOtpRequest request) {
        return ResponseEntity.ok(emailVerificationService.resendOtp(request));
    }
}
