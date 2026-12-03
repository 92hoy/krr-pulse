package com.krrpulse.race;

import java.util.concurrent.atomic.AtomicInteger;

import org.springframework.stereotype.Component;

/** The "+50ms consumer delay" switch, applied to every consumer's per-message processing. */
@Component
public class ConsumerDelay {
    private final AtomicInteger delayMs = new AtomicInteger();

    public int get() {
        return delayMs.get();
    }

    public void set(int ms) {
        delayMs.set(Math.max(0, Math.min(ms, 5_000)));
    }

    /** Simulated business work: sleeps for the configured delay. */
    public void apply() {
        int ms = delayMs.get();
        if (ms > 0) {
            try {
                Thread.sleep(ms);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
    }
}
