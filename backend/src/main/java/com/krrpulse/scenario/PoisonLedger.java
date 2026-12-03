package com.krrpulse.scenario;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import com.krrpulse.race.Broker;

/**
 * Bookkeeping of one poison batch on one broker. The broker adapters only move messages; whether an
 * order succeeds, is retried or is quarantined is decided here, the same way for every broker.
 */
public class PoisonLedger {
    public static final int MAX_RETRY = 3;

    public enum Outcome { SUCCESS, RETRY, QUARANTINE, STALE }

    public final Broker broker;
    public final String runId;
    public final String batchId;
    public final int total;
    public final long startNanos = System.nanoTime();

    final AtomicInteger success = new AtomicInteger();
    final AtomicInteger dlq = new AtomicInteger();
    final Set<String> retrying = ConcurrentHashMap.newKeySet();
    final Map<String, AtomicInteger> reasons = new ConcurrentHashMap<>();
    final Map<String, Map<String, Object>> items = Collections.synchronizedMap(new LinkedHashMap<>());
    final Set<String> awaitingRecovery = ConcurrentHashMap.newKeySet();
    final Map<String, String> recoveredAt = new ConcurrentHashMap<>();
    volatile boolean quarantineAnnounced;

    public PoisonLedger(Broker broker, String runId, String batchId, int total) {
        this.broker = broker;
        this.runId = runId;
        this.batchId = batchId;
        this.total = total;
        reasons.put("NEGATIVE_QUANTITY", new AtomicInteger());
        reasons.put("PG_TIMEOUT", new AtomicInteger());
    }

    /**
     * Runs the business logic for one delivery.
     *
     * @param retry  retries already made for this order (0 on the first delivery)
     * @param replay true for an order re-published by DLQ replay
     */
    public Outcome handle(PoisonOrder order, int retry, boolean replay) {
        if (!batchId.equals(order.batchId())) {
            return Outcome.STALE;
        }
        try {
            OrderFailure.process(order);
            retrying.remove(order.orderId());
            success.incrementAndGet();
            if (replay) {
                recoveredAt.put(order.orderId(), Instant.now().toString());
                awaitingRecovery.remove(order.orderId());
            }
            return Outcome.SUCCESS;
        } catch (OrderFailure failure) {
            if (retry < MAX_RETRY) {
                retrying.add(order.orderId());
                return Outcome.RETRY;
            }
            retrying.remove(order.orderId());
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("dlqId", order.dlqId());
            item.put("orderId", order.orderId());
            item.put("status", "QUARANTINED");
            item.put("reasonCode", failure.code);
            item.put("reasonLabel", failure.label);
            item.put("errorMessage", failure.getMessage());
            item.put("retryCount", retry);
            item.put("maxRetry", MAX_RETRY);
            item.put("quarantinedAt", Instant.now().toString());
            item.put("rawPayload", order.rawPayload());
            items.put(order.orderId(), item);
            reasons.get(failure.code).incrementAndGet();
            dlq.incrementAndGet();
            awaitingRecovery.remove(order.orderId());
            return Outcome.QUARANTINE;
        }
    }

    /** Backoff before retry n+1: 40, 80, 120ms. */
    public static long backoffMs(int retry) {
        return 40L * (retry + 1);
    }

    boolean settled() {
        return success.get() + dlq.get() >= total;
    }

    /** Called by DLQ replay for an order it re-published to the main destination. */
    void markRecovering(PoisonOrder original) {
        awaitingRecovery.add(original.orderId());
        dlq.decrementAndGet();
        reasons.get(original.quantity() <= 0 ? "NEGATIVE_QUANTITY" : "PG_TIMEOUT").decrementAndGet();
        items.remove(original.orderId());
    }

    void markStillFailed(PoisonOrder original) {
        Map<String, Object> item = items.get(original.orderId());
        if (item != null) {
            item.put("quarantinedAt", Instant.now().toString());
        }
    }

    public Map<String, Object> summary() {
        Map<String, Object> s = new LinkedHashMap<>();
        s.put("successCount", success.get());
        s.put("retryingCount", retrying.size());
        s.put("dlqCount", dlq.get());
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("NEGATIVE_QUANTITY", reasons.get("NEGATIVE_QUANTITY").get());
        r.put("PG_TIMEOUT", reasons.get("PG_TIMEOUT").get());
        s.put("reasonBreakdown", r);
        return s;
    }

    public List<Map<String, Object>> items() {
        synchronized (items) {
            return new ArrayList<>(items.values());
        }
    }

    long elapsedMs() {
        return (System.nanoTime() - startNanos) / 1_000_000;
    }
}
