package com.krrpulse.race;

import java.util.EnumMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

public class RaceRun {
    public final String runId;
    public final int total;
    public final long startNanos;
    public final int consumerDelayMs;
    public final Map<Broker, LaneMetrics> lanes = new EnumMap<>(Broker.class);
    public final AtomicInteger finishOrder = new AtomicInteger();
    public volatile boolean completed;

    public RaceRun(String runId, int total, int consumerDelayMs) {
        this.runId = runId;
        this.total = total;
        this.consumerDelayMs = consumerDelayMs;
        for (Broker b : Broker.values()) {
            lanes.put(b, new LaneMetrics(b, total));
        }
        this.startNanos = System.nanoTime();
    }

    public long elapsedMs() {
        return (System.nanoTime() - startNanos) / 1_000_000;
    }
}
