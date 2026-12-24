package com.matchajob.cv.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.matchajob.client.AiWorkerClient;
import com.matchajob.client.dto.CVExtractResponse;
import com.matchajob.client.dto.EmbeddingsResponse;
import com.matchajob.cv.model.CvVersion;
import com.matchajob.cv.repository.CvVersionRepository;
import com.matchajob.processing.model.ProcessingJob;
import com.matchajob.processing.service.ProcessingJobService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.ResourceAccessException;

import java.io.IOException;
import java.util.List;

@Service
public class CvProcessingOrchestrator {

    private static final Logger log = LoggerFactory.getLogger(CvProcessingOrchestrator.class);
    private static final ObjectMapper PROBLEM_MAPPER = new ObjectMapper();

    private record WorkerProblem(String code, Boolean retryable) {
    }

    private final CvStorageService storageService;
    private final CvVersionRepository cvVersionRepository;
    private final ProcessingJobService jobService;
    private final AiWorkerClient aiWorkerClient;
    private final CvProcessingPersistenceService persistence;

    public CvProcessingOrchestrator(
            CvStorageService storageService,
            CvVersionRepository cvVersionRepository,
            ProcessingJobService jobService,
            AiWorkerClient aiWorkerClient,
            CvProcessingPersistenceService persistence) {
        this.storageService = storageService;
        this.cvVersionRepository = cvVersionRepository;
        this.jobService = jobService;
        this.aiWorkerClient = aiWorkerClient;
        this.persistence = persistence;
    }

    /**
     * Executes CV processing WITHOUT holding a database transaction during external HTTP calls.
     */
    public boolean processSingleJob(ProcessingJob job) {
        var started = jobService.startCvJob(job);
        if (started.isEmpty()) {
            return jobService.getJob(job.getId()).map(current -> "COMPLETED".equals(current.getStatus())).orElse(false);
        }
        ProcessingJob lease = started.get();
        CvVersion cv = cvVersionRepository.findById(lease.getEntityId()).orElse(null);
        if (cv == null) {
            persistence.fail(lease.getEntityId(), lease, "CV metadata was not found.", false);
            return false;
        }

        try {
            byte[] fileBytes = storageService.readFile(cv.getFilePath());
            // STEP 1: HTTP Network call to AI Worker (OUTSIDE TRANSACTION)
            CVExtractResponse extractResponse = aiWorkerClient.extractCv(
                    fileBytes,
                    cv.getFileName(),
                    cv.getMimeType()
            );

            // STEP 2: HTTP Network call for Embeddings (OUTSIDE TRANSACTION)
            String textForEmbedding = extractResponse.getRawText();
            if (textForEmbedding == null || textForEmbedding.isBlank()) {
                throw new IllegalArgumentException("CV text extraction returned no content.");
            }
            EmbeddingsResponse embeddingsResponse = aiWorkerClient.generateEmbeddings(List.of(textForEmbedding));

            // STEP 3: Short Database Transaction to Persist Results
            persistence.complete(cv.getId(), extractResponse, embeddingsResponse, lease);
            return true;

        } catch (Exception ex) {
            boolean isRetryable = isRetryableException(ex);
            String safeReason = ex instanceof IOException ? "CV file could not be read."
                    : ex instanceof ResourceAccessException ? "AI Worker is temporarily unavailable."
                    : ex instanceof HttpStatusCodeException http ? safeHttpErrorReason(http)
                    : "CV processing failed.";
            log.warn("CV job {} failed; retryable={}, cause={}", lease.getId(), isRetryable, ex.getClass().getSimpleName());
            persistence.fail(cv.getId(), lease, safeReason, isRetryable);
            return false;
        }
    }

    private boolean isRetryableException(Exception ex) {
        if (ex instanceof ResourceAccessException) {
            // Timeout or connection refusal
            return true;
        }
        if (ex instanceof HttpStatusCodeException statusEx) {
            WorkerProblem problem = parseProblem(statusEx);
            if (problem != null && (Boolean.FALSE.equals(problem.retryable())
                    || "PROVIDER_CONFIGURATION_ERROR".equals(problem.code()))) {
                return false;
            }
            return statusEx.getStatusCode().is5xxServerError();
        }
        return false;
    }

    private String safeHttpErrorReason(HttpStatusCodeException http) {
        WorkerProblem problem = parseProblem(http);
        String code = problem != null ? problem.code() : null;
        if (code != null) {
            switch (code) {
                case "CV_NO_EXTRACTABLE_TEXT_PDF":
                    return "PDF contains no selectable text. Scanned PDFs require OCR before upload.";
                case "CV_NO_EXTRACTABLE_TEXT_DOCX":
                    return "DOCX file contains no extractable text.";
                case "CV_FILE_TOO_LARGE":
                    return "CV file exceeds the 10MB size limit.";
                case "CV_PAGE_LIMIT_EXCEEDED":
                    return "PDF exceeds the maximum 20 pages limit.";
                case "CV_UNSUPPORTED_FORMAT":
                    return "Unsupported CV file format. Only PDF (.pdf) and Word (.docx) files are supported.";
                case "CV_FILE_EMPTY":
                    return "Uploaded CV file is empty.";
                case "CV_CORRUPT_FILE":
                    return "CV file is corrupted or could not be parsed.";
                case "PROVIDER_CONFIGURATION_ERROR":
                    return "AI Worker provider configuration is invalid.";
                case "EMBEDDING_CREDENTIALS_MISSING":
                    return "AI embedding provider credentials are missing and fallback is disabled.";
                case "EMBEDDING_CONFIG_INVALID":
                    return "AI embedding model configuration is invalid.";
                case "EMBEDDING_UPSTREAM_INVALID":
                    return "AI embedding provider returned an invalid vector response.";
                case "EMBEDDING_UNAVAILABLE":
                    return "AI embedding provider is unavailable and fallback is disabled.";
                default:
                    break;
            }
        }
        return "AI Worker returned HTTP " + http.getStatusCode().value() + ".";
    }

    private WorkerProblem parseProblem(HttpStatusCodeException ex) {
        String body = ex.getResponseBodyAsString();
        if (body == null || body.isBlank()) {
            return null;
        }
        try {
            JsonNode root = PROBLEM_MAPPER.readTree(body);
            if (!root.isObject()) {
                return null;
            }
            String code = root.path("code").isTextual() ? root.path("code").asText() : null;
            Boolean retryable = root.path("retryable").isBoolean() ? root.path("retryable").asBoolean() : null;
            return new WorkerProblem(code, retryable);
        } catch (Exception ignored) {
            return null;
        }
    }
}
