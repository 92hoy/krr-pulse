package com.krrpulse.race;

import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Shared scheduler for the 100-150ms progress events of the signature cards. */
@Component
public class ProgressTicker {
    private final ScheduledExecutorService scheduler =
            Executors.newScheduledThreadPool(2, WorkerPools.named("progress-tick"));
    private final long tickMs;

    public ProgressTicker(@Value("${krr.race.tick-ms}") long tickMs) {
        this.tickMs = tickMs;
    }

    public ScheduledFuture<?> every(Runnable r) {
        return scheduler.scheduleAtFixedRate(r, tickMs, tickMs, TimeUnit.MILLISECONDS);
    }

    public ScheduledExecutorService scheduler() {
        return scheduler;
    }
}
