package com.matchajob.auth.repository;

import com.matchajob.auth.model.EmailVerificationOtp;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface EmailVerificationOtpRepository extends JpaRepository<EmailVerificationOtp, UUID> {

    Optional<EmailVerificationOtp> findTopByEmailOrderByCreatedAtDesc(String email);

    Optional<EmailVerificationOtp> findTopByEmailAndUsedAtIsNullAndInvalidatedAtIsNullOrderByCreatedAtDesc(String email);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE EmailVerificationOtp o SET o.invalidatedAt = :now "
            + "WHERE o.userId = :userId AND o.usedAt IS NULL AND o.invalidatedAt IS NULL")
    int invalidateActiveOtpsForUser(@Param("userId") UUID userId, @Param("now") Instant now);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE EmailVerificationOtp o SET o.usedAt = :now "
            + "WHERE o.id = :id AND o.usedAt IS NULL AND o.invalidatedAt IS NULL AND o.expiresAt > :now")
    int consumeOtpAtomically(@Param("id") UUID id, @Param("now") Instant now);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE EmailVerificationOtp o SET o.attemptCount = o.attemptCount + 1, "
            + "o.invalidatedAt = CASE WHEN (o.attemptCount + 1) >= :maxAttempts THEN :now ELSE o.invalidatedAt END "
            + "WHERE o.id = :id AND o.usedAt IS NULL AND o.invalidatedAt IS NULL")
    int incrementAttemptAndInvalidateIfMax(
            @Param("id") UUID id,
            @Param("maxAttempts") int maxAttempts,
            @Param("now") Instant now
    );
}
