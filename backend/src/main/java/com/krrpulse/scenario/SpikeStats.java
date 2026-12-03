package com.krrpulse.scenario;

import java.util.Arrays;
import java.util.concurrent.atomic.AtomicInteger;

import com.krrpulse.race.Broker;

public class SpikeStats {
    public final Broker broker;
    public final int count;
    public final AtomicInteger published = new AtomicInteger();
    public final AtomicInteger consumed = new AtomicInteger();
    public volatile long retained;
    public volatile long trimmed;
    public volatile boolean done;
    public volatile long finishNanos;
    public volatile String note;
    public final long startNanos = System.nanoTime();
    private final double[] latencyMs;

    public SpikeStats(Broker broker, int count) {
        this.broker = broker;
        this.count = count;
        this.latencyMs = new double[count];
    }

    /** Records one consumed message; ignores anything past {@code count}. */
    public void recordConsumed(long publishNanos, long nowNanos) {
        int i = consumed.getAndIncrement();
        if (i < count) {
            latencyMs[i] = (nowNanos - publishNanos) / 1_000_000.0;
        } else {
            consumed.decrementAndGet();
        }
    }

    public double[] avgAndP99() {
        int n = Math.min(consumed.get(), count);
        if (n == 0) {
            return new double[]{0, 0};
        }
        double[] s = Arrays.copyOf(latencyMs, n);
        Arrays.sort(s);
        double sum = 0;
        for (double v : s) {
            sum += v;
        }
        return new double[]{sum / n, s[Math.max(0, (int) Math.ceil(0.99 * n) - 1)]};
    }
}
