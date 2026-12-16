package com.matchajob.cv;

import com.matchajob.client.AiWorkerClient;
import com.matchajob.cv.model.CvVersion;
import com.matchajob.cv.repository.CvVersionRepository;
import com.matchajob.cv.service.CvProcessingOrchestrator;
import com.matchajob.cv.service.CvProcessingPersistenceService;
import com.matchajob.cv.service.CvStorageService;
import com.matchajob.processing.model.ProcessingJob;
import com.matchajob.processing.service.ProcessingJobService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.HttpServerErrorException;

import java.nio.charset.StandardCharsets;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class CvProcessingOrchestratorTest {

    @Mock CvStorageService storageService;
    @Mock CvVersionRepository cvVersionRepository;
    @Mock ProcessingJobService jobService;
    @Mock AiWorkerClient aiWorkerClient;
    @Mock CvProcessingPersistenceService persistence;

    private CvProcessingOrchestrator orchestrator;
    private ProcessingJob lease;
    private CvVersion cv;

    @BeforeEach
    void setUp() throws Exception {
        orchestrator = new CvProcessingOrchestrator(
                storageService, cvVersionRepository, jobService, aiWorkerClient, persistence);
        UUID cvId = UUID.randomUUID();
        cv = CvVersion.builder()
                .id(cvId)
                .filePath("cvs/test.pdf")
                .fileName("test.pdf")
                .mimeType("application/pdf")
                .build();
        lease = ProcessingJob.builder()
                .id(UUID.randomUUID())
                .entityId(cvId)
                .status("PROCESSING")
                .leaseToken("lease-1")
                .build();
        when(jobService.startCvJob(lease)).thenReturn(Optional.of(lease));
        when(cvVersionRepository.findById(cvId)).thenReturn(Optional.of(cv));
        when(storageService.readFile("cvs/test.pdf")).thenReturn(new byte[]{1, 2, 3});
    }

    @Test
    void scannedPdfErrorIsMappedToClearNonRetryableReason() {
        String body = "{\"code\":\"CV_NO_EXTRACTABLE_TEXT_PDF\",\"retryable\":false,\"detail\":\"PDF has no extractable text; scanned PDFs require OCR before upload.\"}";
        when(aiWorkerClient.extractCv(new byte[]{1, 2, 3}, "test.pdf", "application/pdf"))
                .thenThrow(HttpClientErrorException.create(
                        HttpStatus.BAD_REQUEST, "Bad Request", HttpHeaders.EMPTY,
                        body.getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8));

        assertThat(orchestrator.processSingleJob(lease)).isFalse();
        verify(persistence).fail(
                cv.getId(),
                lease,
                "PDF contains no selectable text. Scanned PDFs require OCR before upload.",
                false);
    }

    @Test
    void emptyDocxErrorIsMappedToClearNonRetryableReason() {
        String body = "{\"code\":\"CV_NO_EXTRACTABLE_TEXT_DOCX\",\"retryable\":false,\"detail\":\"DOCX has no extractable text.\"}";
        when(aiWorkerClient.extractCv(new byte[]{1, 2, 3}, "test.pdf", "application/pdf"))
                .thenThrow(HttpClientErrorException.create(
                        HttpStatus.BAD_REQUEST, "Bad Request", HttpHeaders.EMPTY,
                        body.getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8));

        assertThat(orchestrator.processSingleJob(lease)).isFalse();
        verify(persistence).fail(cv.getId(), lease, "DOCX file contains no extractable text.", false);
    }

    @Test
    void providerConfiguration503IsNonRetryable() {
        String body = "{\"code\":\"PROVIDER_CONFIGURATION_ERROR\",\"retryable\":false,\"detail\":\"Unsupported AI provider configuration.\"}";
        when(aiWorkerClient.extractCv(new byte[]{1, 2, 3}, "test.pdf", "application/pdf"))
                .thenThrow(HttpServerErrorException.create(
                        HttpStatus.SERVICE_UNAVAILABLE, "Service Unavailable", HttpHeaders.EMPTY,
                        body.getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8));

        assertThat(orchestrator.processSingleJob(lease)).isFalse();
        verify(persistence).fail(
                cv.getId(), lease, "AI Worker provider configuration is invalid.", false);
    }

    @Test
    void generic503RemainsRetryable() {
        when(aiWorkerClient.extractCv(new byte[]{1, 2, 3}, "test.pdf", "application/pdf"))
                .thenThrow(HttpServerErrorException.create(
                        HttpStatus.SERVICE_UNAVAILABLE, "Service Unavailable", HttpHeaders.EMPTY,
                        new byte[0], StandardCharsets.UTF_8));

        assertThat(orchestrator.processSingleJob(lease)).isFalse();
        verify(persistence).fail(cv.getId(), lease, "AI Worker returned HTTP 503.", true);
    }
}
