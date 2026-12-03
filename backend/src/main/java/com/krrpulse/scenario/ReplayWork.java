package com.krrpulse.scenario;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;

import com.krrpulse.race.ConsumerDelay;

public final class ReplayWork {
    private ReplayWork() {}

    /** Re-processes {@code n} fetched orders on the pool, with the consumer delay per order. */
    public static void processAll(int n, ExecutorService pool, ConsumerDelay delay, ReplayStats stats)
            throws InterruptedException {
        CountDownLatch done = new CountDownLatch(n);
        for (int i = 0; i < n; i++) {
            pool.execute(() -> {
                try {
                    delay.apply();
                    stats.processed.incrementAndGet();
                } finally {
                    done.countDown();
                }
            });
        }
        done.await();
    }
}
