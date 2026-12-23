package com.matchajob.processing.service;

/**
 * Thrown when a processing job cannot be requeued or mutated because another
 * worker currently holds a live lease on it.
 */
public class ProcessingJobConflictException extends RuntimeException {
    public ProcessingJobConflictException(String message) {
        super(message);
    }
}
