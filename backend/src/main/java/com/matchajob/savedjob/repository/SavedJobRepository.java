package com.matchajob.savedjob.repository;

import com.matchajob.savedjob.model.SavedJob;
import com.matchajob.savedjob.model.SavedJobId;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.UUID;

@Repository
public interface SavedJobRepository extends JpaRepository<SavedJob, SavedJobId> {

    Optional<SavedJob> findByIdUserIdAndIdJobId(UUID userId, UUID jobId);

    boolean existsByIdUserIdAndIdJobId(UUID userId, UUID jobId);

    void deleteByIdUserIdAndIdJobId(UUID userId, UUID jobId);
}
