package com.krrpulse.scenario;

import java.util.concurrent.atomic.AtomicInteger;

import com.krrpulse.race.Broker;

public class ReplayStats {
    public final Broker broker;
    public final int fromOffset;
    public final int totalCount;
    public final AtomicInteger processed = new AtomicInteger();
    public volatile int availableCount = -1; // unknown until the adapter has looked
    public volatile boolean done;
    public volatile String note;
    public volatile long finishNanos;
    public final long startNanos = System.nanoTime();

    public ReplayStats(Broker broker, int fromOffset, int totalCount) {
        this.broker = broker;
        this.fromOffset = fromOffset;
        this.totalCount = totalCount;
    }
}
