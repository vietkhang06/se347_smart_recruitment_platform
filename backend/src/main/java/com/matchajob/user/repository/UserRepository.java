package com.matchajob.user.repository;

import com.matchajob.user.model.User;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface UserRepository extends JpaRepository<User, UUID>, JpaSpecificationExecutor<User> {

    Optional<User> findByEmail(String email);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<User> findForProfileUpdateById(UUID id);

    Optional<User> findByGoogleSub(String googleSub);

    boolean existsByEmail(String email);

    long countByRoleAndStatusAndDeletedAtIsNull(String role, String status);

    @Query(value = "SELECT 1 FROM pg_advisory_xact_lock(:lockKey)", nativeQuery = true)
    Integer acquireAdvisoryXactLock(@Param("lockKey") long lockKey);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("UPDATE User u SET u.tokenVersion = COALESCE(u.tokenVersion, 0) + 1 WHERE u.id = :id")
    int incrementTokenVersionAtomically(@Param("id") UUID id);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("""
            UPDATE User u
            SET u.passwordHash = :passwordHash,
                u.authProvider = CASE WHEN LOWER(u.authProvider) = 'google' THEN 'hybrid' ELSE u.authProvider END,
                u.tokenVersion = COALESCE(u.tokenVersion, 0) + 1,
                u.updatedAt = :updatedAt
            WHERE u.id = :id AND u.deletedAt IS NULL
            """)
    int updatePasswordAndIncrementTokenVersionAtomically(
            @Param("id") UUID id,
            @Param("passwordHash") String passwordHash,
            @Param("updatedAt") Instant updatedAt
    );
}
