package com.krrpulse.race;

import java.text.NumberFormat;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ThreadPoolExecutor;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import com.krrpulse.sse.SseHub;

/**
 * Runs the 2,000-order race: one bounded worker pool per broker publishes the same orders at the
 * same moment, and a ticker streams RACE_PROGRESS / RACE_MILESTONE / RACE_FINISHED snapshots.
 */
@Service
public class RaceService {

    private static final Logger log = LoggerFactory.getLogger(RaceService.class);
    private static final int[] MILESTONES = {25, 50, 75};

    private final List<BrokerLane> lanes;
    private final RaceTracker tracker;
    private final ConsumerDelay delay;
    private final RaceSettings settings;
    private final SseHub hub;
    private final Map<Broker, ThreadPoolExecutor> publisherPools = new LinkedHashMap<>();

    public RaceService(List<BrokerLane> lanes, RaceTracker tracker, ConsumerDelay delay,
                       RaceSettings settings, SseHub hub) {
        this.lanes = lanes.stream().sorted(Comparator.comparing(BrokerLane::broker)).toList();
        this.tracker = tracker;
        this.delay = delay;
        this.settings = settings;
        this.hub = hub;
        for (BrokerLane lane : this.lanes) {
            publisherPools.put(lane.broker(), WorkerPools.bounded(
                    "publish-" + lane.broker().name().toLowerCase(Locale.ROOT),
                    settings.publisherThreads, settings.publisherQueueCapacity));
        }
    }

    public synchronized RaceRun start(Integer requestedTotal) {
        int total = requestedTotal == null ? settings.totalCount : Math.max(1, Math.min(requestedTotal, 100_000));
        for (BrokerLane lane : lanes) {
            try {
                lane.ensureReady();
                lane.purge();
            } catch (Exception e) {
                throw new BrokerUnavailableException(lane.broker().label() + " is not reachable: " + e.getMessage(), e);
            }
        }
        RaceRun run = new RaceRun(Ids.newRunId(), total, delay.get());
        tracker.setCurrent(run);

        Map<String, Object> started = new LinkedHashMap<>();
        started.put("totalCount", total);
        started.put("consumerDelayMs", run.consumerDelayMs);
        started.put("brokers", lanes.stream().map(l -> l.broker().name()).toList());
        hub.publish("RACE_STARTED", run.runId, 0, started);

        // All lanes start publishing at the same instant.
        CountDownLatch gate = new CountDownLatch(1);
        for (BrokerLane lane : lanes) {
            ThreadPoolExecutor pool = publisherPools.get(lane.broker());
            LaneMetrics metrics = run.lanes.get(lane.broker());
            WorkerPools.daemon("race-submit-" + lane.broker().name(), () -> {
                try {
                    gate.await();
                    for (int seq = 1; seq <= total && tracker.current() == run; seq++) {
                        int s = seq;
                        pool.execute(() -> lane.publish(run, metrics, new OrderMessage(run.runId, s, System.nanoTime())));
                    }
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                } catch (Exception e) {
                    log.error("Publisher for {} failed", lane.broker(), e);
                }
            }).start();
        }
        gate.countDown();
        log.info("Race {} started: {} orders x {} brokers, consumer delay {}ms", run.runId, total, lanes.size(), run.consumerDelayMs);
        return run;
    }

    /**
     * Load-test mode: opens a run but publishes nothing. Orders arrive one HTTP request at a time
     * from k6 (see {@link #publishExternal}), and the usual ticker/SSE pipeline reports progress.
     */
    public synchronized RaceRun startExternal(Integer requestedTotal) {
        int total = requestedTotal == null ? settings.totalCount : Math.max(1, Math.min(requestedTotal, 100_000));
        for (BrokerLane lane : lanes) {
            try {
                lane.ensureReady();
                lane.purge();
            } catch (Exception e) {
                throw new BrokerUnavailableException(lane.broker().label() + " is not reachable: " + e.getMessage(), e);
            }
        }
        RaceRun run = new RaceRun(Ids.newRunId(), total, delay.get());
        tracker.setCurrent(run);
        Map<String, Object> started = new LinkedHashMap<>();
        started.put("totalCount", total);
        started.put("consumerDelayMs", run.consumerDelayMs);
        started.put("brokers", lanes.stream().map(l -> l.broker().name()).toList());
        started.put("source", "LOAD_TEST");
        hub.publish("RACE_STARTED", run.runId, 0, started);
        return run;
    }

    /** Publishes order {@code seq} of the current run to every broker, on the calling (HTTP) thread. */
    public void publishExternal(String runId, int seq) {
        RaceRun run = tracker.current();
        if (run == null || !run.runId.equals(runId)) {
            throw new IllegalStateException("Run " + runId + " is not the current run");
        }
        if (seq < 1 || seq > run.total) {
            throw new IllegalArgumentException("seq must be between 1 and " + run.total);
        }
        long now = System.nanoTime();
        for (BrokerLane lane : lanes) {
            lane.publish(run, run.lanes.get(lane.broker()), new OrderMessage(run.runId, seq, now));
        }
    }

    public synchronized void reset() {
        tracker.setCurrent(null);
        for (BrokerLane lane : lanes) {
            try {
                if (lane.isReady()) {
                    lane.purge();
                }
            } catch (Exception e) {
                log.warn("Purge failed for {}: {}", lane.broker(), e.toString());
            }
        }
    }

    @Scheduled(fixedRateString = "${krr.race.tick-ms}")
    public void tick() {
        RaceRun run = tracker.current();
        if (run == null || run.completed) {
            return;
        }
        long now = System.nanoTime();
        long elapsedMs = run.elapsedMs();
        List<LaneMetrics> newlyFinished = new ArrayList<>();
        List<Object[]> milestones = new ArrayList<>();

        for (BrokerLane bl : lanes) {
            LaneMetrics lane = run.lanes.get(bl.broker());
            if (lane.finishAnnounced) {
                continue;
            }
            int processed = lane.processed.get();
            hub.publish("RACE_PROGRESS", run.runId, elapsedMs, snapshot(run, lane, processed, now, null));
            for (int i = 0; i < MILESTONES.length; i++) {
                if (!lane.milestoneSent[i] && processed * 100L >= (long) MILESTONES[i] * lane.total) {
                    lane.milestoneSent[i] = true;
                    milestones.add(new Object[]{lane, MILESTONES[i], processed});
                }
            }
            if (lane.finished()) {
                lane.finishAnnounced = true;
                newlyFinished.add(lane);
            }
        }
        for (Object[] m : milestones) {
            LaneMetrics lane = (LaneMetrics) m[0];
            int stage = (int) m[1];
            int processed = (int) m[2];
            Map<String, Object> milestone = new LinkedHashMap<>();
            milestone.put("reached", true);
            milestone.put("stage", stage + "%");
            milestone.put("message", String.format("[%s] %s / %s건 처리 돌파 (%d%%)",
                    lane.broker.label(), fmt(stage * (long) lane.total / 100), fmt(lane.total), stage));
            hub.publish("RACE_MILESTONE", run.runId, elapsedMs, snapshot(run, lane, processed, now, milestone));
        }
        newlyFinished.sort(Comparator.comparingInt(l -> l.rank));
        for (LaneMetrics lane : newlyFinished) {
            hub.publish("RACE_FINISHED", run.runId, elapsedMs, finished(run, lane));
        }
        if (run.lanes.values().stream().allMatch(l -> l.finishAnnounced)) {
            run.completed = true;
            log.info("Race {} complete: {}", run.runId, status(run));
        }
    }

    private Map<String, Object> snapshot(RaceRun run, LaneMetrics lane, int processed, long now, Map<String, Object> milestone) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("broker", lane.broker.name());
        p.put("processedCount", processed);
        p.put("totalCount", lane.total);
        p.put("progressPercent", round1(processed * 100.0 / lane.total));
        p.put("currentTps", lane.finished() ? avgTps(run, lane) : windowTps(run, lane, processed, now));
        p.put("backlogCount", lane.backlog());
        p.put("backlogLabel", lane.broker.backlogLabel());
        p.put("milestone", milestone);
        return p;
    }

    private Map<String, Object> finished(RaceRun run, LaneMetrics lane) {
        double durationSec = durationSec(run, lane);
        long avgTps = avgTps(run, lane);
        double p95 = round1(lane.percentileLatencyMs(95));
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("broker", lane.broker.name());
        p.put("rank", lane.rank);
        p.put("totalCount", lane.total);
        p.put("durationSec", round2(durationSec));
        p.put("avgTps", avgTps);
        p.put("p95LatencyMs", p95);
        p.put("feedMessage", String.format("%.2fs [%s] #%d 완주 (%d위 · 평균 %s TPS)",
                durationSec, lane.broker.label(), lane.total, lane.rank, fmt(avgTps)));
        return p;
    }

    /** Throughput over roughly the last second, from samples taken on each tick. */
    private long windowTps(RaceRun run, LaneMetrics lane, int processed, long now) {
        if (lane.windowSize == lane.windowNanos.length) {
            System.arraycopy(lane.windowNanos, 1, lane.windowNanos, 0, lane.windowSize - 1);
            System.arraycopy(lane.windowCount, 1, lane.windowCount, 0, lane.windowSize - 1);
            lane.windowSize--;
        }
        lane.windowNanos[lane.windowSize] = now;
        lane.windowCount[lane.windowSize] = processed;
        lane.windowSize++;
        long baseNanos = run.startNanos;
        int baseCount = 0;
        for (int i = lane.windowSize - 1; i >= 0; i--) {
            if (now - lane.windowNanos[i] >= 1_000_000_000L) {
                baseNanos = lane.windowNanos[i];
                baseCount = lane.windowCount[i];
                break;
            }
        }
        double dt = (now - baseNanos) / 1e9;
        return dt <= 0 ? 0 : Math.round((processed - baseCount) / dt);
    }

    private static double durationSec(RaceRun run, LaneMetrics lane) {
        long end = lane.finished() ? lane.finishNanos.get() : System.nanoTime();
        return (end - run.startNanos) / 1e9;
    }

    private static long avgTps(RaceRun run, LaneMetrics lane) {
        double d = durationSec(run, lane);
        return d <= 0 ? 0 : Math.round(lane.processed.get() / d);
    }

    /** Plain JSON status, used by k6 and for debugging. */
    public Map<String, Object> status(RaceRun run) {
        Map<String, Object> s = new LinkedHashMap<>();
        if (run == null) {
            s.put("state", "IDLE");
            s.put("consumerDelayMs", delay.get());
            return s;
        }
        s.put("runId", run.runId);
        s.put("state", run.lanes.values().stream().allMatch(LaneMetrics::finished) ? "FINISHED" : "RUNNING");
        s.put("elapsedMs", run.elapsedMs());
        s.put("totalCount", run.total);
        s.put("consumerDelayMs", run.consumerDelayMs);
        List<Map<String, Object>> brokers = new ArrayList<>();
        for (LaneMetrics lane : run.lanes.values()) {
            Map<String, Object> b = new LinkedHashMap<>();
            b.put("broker", lane.broker.name());
            b.put("publishedCount", lane.published.get());
            b.put("publishFailedCount", lane.publishFailed.get());
            b.put("processedCount", lane.processed.get());
            b.put("backlogCount", lane.backlog());
            b.put("finished", lane.finished());
            b.put("rank", lane.rank);
            b.put("durationSec", round2(durationSec(run, lane)));
            b.put("avgTps", avgTps(run, lane));
            b.put("p50LatencyMs", round1(lane.percentileLatencyMs(50)));
            b.put("p95LatencyMs", round1(lane.percentileLatencyMs(95)));
            b.put("p99LatencyMs", round1(lane.percentileLatencyMs(99)));
            brokers.add(b);
        }
        s.put("brokers", brokers);
        return s;
    }

    public List<BrokerLane> lanes() {
        return lanes;
    }

    static String fmt(long n) {
        return NumberFormat.getIntegerInstance(Locale.US).format(n);
    }

    static double round1(double v) {
        return Math.round(v * 10) / 10.0;
    }

    static double round2(double v) {
        return Math.round(v * 100) / 100.0;
    }
}
