package com.krrpulse.scenario;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.atomic.AtomicBoolean;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import com.krrpulse.race.Ids;
import com.krrpulse.race.ProgressTicker;
import com.krrpulse.race.WorkerPools;
import com.krrpulse.sse.SseHub;

/** Bursts the same number of messages into all three brokers at once. */
@Service
public class SpikeService {

    private static final Logger log = LoggerFactory.getLogger(SpikeService.class);

    private final List<SpikeAdapter> adapters;
    private final ProgressTicker ticker;
    private final SseHub hub;
    private final AtomicBoolean busy = new AtomicBoolean();

    public SpikeService(List<SpikeAdapter> adapters, ProgressTicker ticker, SseHub hub) {
        this.adapters = adapters.stream().sorted(Comparator.comparing(SpikeAdapter::broker)).toList();
        this.ticker = ticker;
        this.hub = hub;
    }

    public String spike(int count) {
        if (count < 1 || count > 100_000) {
            throw new IllegalArgumentException("count must be between 1 and 100000");
        }
        if (!busy.compareAndSet(false, true)) {
            throw new IllegalStateException("A spike is already running");
        }
        String runId = Ids.newRunId();
        List<SpikeStats> stats = new ArrayList<>();
        List<Thread> workers = new ArrayList<>();
        for (SpikeAdapter a : adapters) {
            SpikeStats s = new SpikeStats(a.broker(), count);
            stats.add(s);
            workers.add(WorkerPools.daemon("spike-" + a.broker().name(), () -> {
                try {
                    a.spike(runId, count, s);
                } catch (Exception e) {
                    log.error("{} spike failed", a.broker(), e);
                    s.note = "Spike failed: " + e.getMessage();
                } finally {
                    s.finishNanos = System.nanoTime();
                    s.done = true;
                }
            }));
        }
        long start = System.nanoTime();
        boolean[] announced = new boolean[adapters.size()];
        ScheduledFuture<?>[] tick = new ScheduledFuture<?>[1];
        tick[0] = ticker.every(() -> {
            long elapsed = (System.nanoTime() - start) / 1_000_000;
            boolean all = true;
            for (int i = 0; i < stats.size(); i++) {
                if (announced[i]) {
                    continue;
                }
                SpikeStats s = stats.get(i);
                SpikeAdapter a = adapters.get(i);
                hub.publish("SPIKE_PROGRESS", runId, elapsed, payload(a, s, false));
                if (s.done) {
                    announced[i] = true;
                    hub.publish("SPIKE_COMPLETED", runId, elapsed, payload(a, s, true));
                } else {
                    all = false;
                }
            }
            if (all) {
                busy.set(false);
                tick[0].cancel(false);
            }
        });
        workers.forEach(Thread::start);
        return runId;
    }

    private static Map<String, Object> payload(SpikeAdapter a, SpikeStats s, boolean completed) {
        double[] lat = s.avgAndP99();
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("broker", s.broker.name());
        p.put("count", s.count);
        p.put("publishedCount", s.published.get());
        p.put("processedCount", Math.min(s.consumed.get(), s.count));
        p.put("retainedCount", s.retained);
        p.put("maxLen", a.maxLen());
        p.put("trimmedCount", s.trimmed);
        p.put("avgLatencyMs", Math.round(lat[0] * 100) / 100.0);
        p.put("p99LatencyMs", Math.round(lat[1] * 100) / 100.0);
        if (completed) {
            long ms = (s.finishNanos - s.startNanos) / 1_000_000;
            p.put("durationMs", ms);
            p.put("note", s.note);
            p.put("feedMessage", String.format("[%s] 스파이크 %,d건 · 평균 %.2fms / p99 %.2fms · 보존 %,d건",
                    s.broker.label(), s.count, lat[0], lat[1], s.retained));
        }
        return p;
    }
}
