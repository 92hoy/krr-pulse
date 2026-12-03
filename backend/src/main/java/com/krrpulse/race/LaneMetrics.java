package com.krrpulse.race;

import java.util.Arrays;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicIntegerArray;
import java.util.concurrent.atomic.AtomicLong;

/** Per-broker counters for one race run. Written by consumer threads, read by the SSE ticker. */
public class LaneMetrics {
    public final Broker broker;
    public final int total;
    public final AtomicInteger published = new AtomicInteger();
    public final AtomicInteger publishFailed = new AtomicInteger();
    public final AtomicInteger processed = new AtomicInteger();
    public final AtomicLong finishNanos = new AtomicLong();
    public volatile int rank;

    private final AtomicIntegerArray seen;
    private final double[] latencyMs;

    // Ticker-thread-only state.
    final boolean[] milestoneSent = new boolean[3];
    boolean finishAnnounced;
    final long[] windowNanos = new long[64];
    final int[] windowCount = new int[64];
    int windowSize;

    public LaneMetrics(Broker broker, int total) {
        this.broker = broker;
        this.total = total;
        this.seen = new AtomicIntegerArray(total + 1);
        this.latencyMs = new double[total + 1];
    }

    /** @return true when this call completed the lane (processed == total). */
    public boolean recordProcessed(int seq, long publishNanos, long nowNanos) {
        if (seq < 1 || seq > total || !seen.compareAndSet(seq, 0, 1)) {
            return false; // out of range or redelivery: count each order once
        }
        latencyMs[seq] = (nowNanos - publishNanos) / 1_000_000.0;
        return processed.incrementAndGet() == total && finishNanos.compareAndSet(0, nowNanos);
    }

    public boolean finished() {
        return finishNanos.get() != 0;
    }

    public int backlog() {
        return Math.max(0, published.get() - processed.get());
    }

    public double percentileLatencyMs(double p) {
        int n = processed.get();
        if (n == 0) {
            return 0;
        }
        double[] copy = new double[total];
        int k = 0;
        for (int seq = 1; seq <= total && k < copy.length; seq++) {
            if (seen.get(seq) == 1) {
                copy[k++] = latencyMs[seq];
            }
        }
        double[] values = Arrays.copyOf(copy, k);
        Arrays.sort(values);
        int idx = (int) Math.ceil(p / 100.0 * values.length) - 1;
        return values[Math.max(0, Math.min(idx, values.length - 1))];
    }
}
