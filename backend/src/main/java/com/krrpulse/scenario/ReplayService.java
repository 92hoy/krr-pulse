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
import com.krrpulse.race.RaceRun;
import com.krrpulse.race.RaceTracker;
import com.krrpulse.race.WorkerPools;
import com.krrpulse.sse.SseHub;

/** Re-reads the last race's already-consumed orders on all three brokers at once. */
@Service
public class ReplayService {

    private static final Logger log = LoggerFactory.getLogger(ReplayService.class);

    private final List<ReplayAdapter> adapters;
    private final RaceTracker tracker;
    private final ProgressTicker ticker;
    private final SseHub hub;
    private final AtomicBoolean busy = new AtomicBoolean();

    public ReplayService(List<ReplayAdapter> adapters, RaceTracker tracker, ProgressTicker ticker, SseHub hub) {
        this.adapters = adapters.stream().sorted(Comparator.comparing(ReplayAdapter::broker)).toList();
        this.tracker = tracker;
        this.ticker = ticker;
        this.hub = hub;
    }

    public String replay(int fromOffset) {
        RaceRun source = tracker.current();
        if (source == null) {
            throw new IllegalStateException("Run a race first: there is nothing to replay yet");
        }
        if (!source.lanes.values().stream().allMatch(l -> l.finished())) {
            throw new IllegalStateException("Wait until the race has finished before replaying it");
        }
        if (fromOffset < 0 || fromOffset >= source.total) {
            throw new IllegalArgumentException("fromOffset must be between 0 and " + (source.total - 1));
        }
        if (!busy.compareAndSet(false, true)) {
            throw new IllegalStateException("A replay is already running");
        }
        String runId = Ids.newRunId();
        int total = source.total - fromOffset;
        List<ReplayStats> stats = new ArrayList<>();
        List<Thread> workers = new ArrayList<>();
        for (ReplayAdapter a : adapters) {
            ReplayStats s = new ReplayStats(a.broker(), fromOffset, total);
            stats.add(s);
            workers.add(WorkerPools.daemon("replay-" + a.broker().name(), () -> {
                try {
                    a.replay(source.runId, fromOffset, total, s);
                } catch (Exception e) {
                    log.error("{} replay failed", a.broker(), e);
                    s.note = "Replay failed: " + e.getMessage();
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
                ReplayStats s = stats.get(i);
                if (announced[i]) {
                    continue;
                }
                ReplayAdapter a = adapters.get(i);
                hub.publish("REPLAY_PROGRESS", runId, elapsed, progress(a, s));
                if (s.done) {
                    announced[i] = true;
                    hub.publish("REPLAY_COMPLETED", runId, elapsed, completed(a, s));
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

    private static Map<String, Object> progress(ReplayAdapter a, ReplayStats s) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("broker", s.broker.name());
        p.put("fromOffset", s.fromOffset);
        p.put("currentOffset", s.fromOffset + s.processed.get());
        p.put("processedCount", s.processed.get());
        p.put("totalCount", s.totalCount);
        p.put("availableCount", Math.max(0, s.availableCount));
        p.put("supported", s.availableCount != 0);
        p.put("mechanism", a.mechanism());
        return p;
    }

    private static Map<String, Object> completed(ReplayAdapter a, ReplayStats s) {
        double sec = (s.finishNanos - s.startNanos) / 1e9;
        int processed = s.processed.get();
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("broker", s.broker.name());
        p.put("fromOffset", s.fromOffset);
        p.put("totalCount", s.totalCount);
        p.put("availableCount", Math.max(0, s.availableCount));
        p.put("processedCount", processed);
        p.put("durationSec", Math.round(sec * 100) / 100.0);
        p.put("avgTps", sec <= 0 || processed == 0 ? 0 : Math.round(processed / sec));
        p.put("supported", s.availableCount != 0);
        p.put("mechanism", a.mechanism());
        p.put("note", s.note);
        p.put("feedMessage", String.format("[%s] %,d / %,d건 재처리 (%.2fs)%s",
                s.broker.label(), processed, s.totalCount, sec, processed == 0 ? " · 재처리 불가" : ""));
        return p;
    }
}
