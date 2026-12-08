package com.matchajob.application.service;

import org.springframework.stereotype.Component;

import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Thread-safe lightweight metrics collector for application enrichment queries
 * and asynchronous queue processing latency (p50 / p95 / max).
 */
@Component
public class ApplicationPipelineMetrics {

    private static final int MAX_SAMPLES = 200;

    private final Deque<Long> enrichmentLatencySamples = new ArrayDeque<>(MAX_SAMPLES);
    private final Deque<Long> queueLatencySamples = new ArrayDeque<>(MAX_SAMPLES);
    private final AtomicLong enrichmentBatchCalls = new AtomicLong(0);
    private final AtomicLong enrichmentItemsProcessed = new AtomicLong(0);
    private final AtomicLong enrichmentQueriesExecuted = new AtomicLong(0);
    private final AtomicLong queueExecutionsSuccess = new AtomicLong(0);
    private final AtomicLong queueExecutionsFailed = new AtomicLong(0);

    public synchronized void recordEnrichment(long durationMs, int itemCount, int queryCount) {
        addSample(enrichmentLatencySamples, Math.max(0L, durationMs));
        enrichmentBatchCalls.incrementAndGet();
        enrichmentItemsProcessed.addAndGet(Math.max(0, itemCount));
        enrichmentQueriesExecuted.addAndGet(Math.max(0, queryCount));
    }

    public synchronized void recordQueueExecution(String jobType, long durationMs, boolean success) {
        addSample(queueLatencySamples, Math.max(0L, durationMs));
        if (success) {
            queueExecutionsSuccess.incrementAndGet();
        } else {
            queueExecutionsFailed.incrementAndGet();
        }
    }

    public synchronized Map<String, Object> getSnapshot() {
        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("enrichment", summarize(enrichmentLatencySamples));
        snapshot.put("enrichmentBatchCalls", enrichmentBatchCalls.get());
        snapshot.put("enrichmentItemsProcessed", enrichmentItemsProcessed.get());
        snapshot.put("enrichmentQueriesExecuted", enrichmentQueriesExecuted.get());
        snapshot.put("queueProcessing", summarize(queueLatencySamples));
        snapshot.put("queueExecutionsSuccess", queueExecutionsSuccess.get());
        snapshot.put("queueExecutionsFailed", queueExecutionsFailed.get());
        return snapshot;
    }

    private void addSample(Deque<Long> deque, long value) {
        if (deque.size() >= MAX_SAMPLES) {
            deque.removeFirst();
        }
        deque.addLast(value);
    }

    private Map<String, Object> summarize(Deque<Long> deque) {
        Map<String, Object> stats = new LinkedHashMap<>();
        int count = deque.size();
        stats.put("count", count);
        if (count == 0) {
            stats.put("p50Ms", 0L);
            stats.put("p95Ms", 0L);
            stats.put("maxMs", 0L);
            return stats;
        }
        long[] sorted = new long[count];
        int idx = 0;
        for (Long val : deque) {
            sorted[idx++] = val;
        }
        Arrays.sort(sorted);
        stats.put("p50Ms", percentile(sorted, 0.50));
        stats.put("p95Ms", percentile(sorted, 0.95));
        stats.put("maxMs", sorted[count - 1]);
        return stats;
    }

    private long percentile(long[] sorted, double p) {
        int index = (int) Math.ceil(p * sorted.length) - 1;
        int clamped = Math.max(0, Math.min(sorted.length - 1, index));
        return sorted[clamped];
    }
}
