package com.krrpulse.scenario;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import com.krrpulse.race.Broker;
import com.krrpulse.race.Ids;
import com.krrpulse.race.ProgressTicker;
import com.krrpulse.race.WorkerPools;
import com.krrpulse.sse.SseHub;

/**
 * Sends one identical set of good and poison orders to all three brokers. Each broker retries a
 * failing order up to 3 times with its own mechanism, then quarantines it in its dead-letter store.
 * DLQ replay repairs negative quantities and retries PG timeouts; the simulated gateway stays down
 * for about 10% of orders, and that choice is made once per order so all brokers see the same outcome.
 */
@Service
public class PoisonService {

    private static final Logger log = LoggerFactory.getLogger(PoisonService.class);
    static final double PG_STILL_DOWN_ON_REPLAY = 0.10;

    private final List<PoisonAdapter> adapters;
    private final ProgressTicker ticker;
    private final SseHub hub;
    private final Map<Broker, PoisonLedger> ledgers = new ConcurrentHashMap<>();
    private volatile ScheduledFuture<?> progressTick;
    private final ExecutorService replayPool = WorkerPools.fixed("dlq-replay", 3);

    public PoisonService(List<PoisonAdapter> adapters, ProgressTicker ticker, SseHub hub) {
        this.adapters = adapters.stream().sorted(Comparator.comparing(PoisonAdapter::broker)).toList();
        this.ticker = ticker;
        this.hub = hub;
    }

    public synchronized String inject(int badCount, int goodCount) throws Exception {
        if (badCount < 0 || goodCount < 0 || badCount + goodCount == 0 || badCount + goodCount > 10_000) {
            throw new IllegalArgumentException("badCount + goodCount must be between 1 and 10000");
        }
        for (PoisonAdapter a : adapters) {
            a.ensureReady();
        }
        stopTick();
        String runId = Ids.newRunId();
        String batchId = "b" + Long.toHexString(System.nanoTime());
        List<PoisonOrder> orders = generate(batchId, badCount, goodCount);

        Map<Broker, PoisonLedger> fresh = new LinkedHashMap<>();
        for (PoisonAdapter a : adapters) {
            fresh.put(a.broker(), new PoisonLedger(a.broker(), runId, batchId, orders.size()));
        }
        ledgers.clear();
        ledgers.putAll(fresh);
        long start = System.nanoTime();
        progressTick = ticker.every(() -> tick(runId, fresh, start));
        for (PoisonAdapter a : adapters) {
            a.start(fresh.get(a.broker()), orders);
        }
        return runId;
    }

    private void tick(String runId, Map<Broker, PoisonLedger> batch, long start) {
        long elapsed = (System.nanoTime() - start) / 1_000_000;
        boolean all = true;
        for (PoisonAdapter a : adapters) {
            PoisonLedger l = batch.get(a.broker());
            if (l.quarantineAnnounced) {
                continue;
            }
            hub.publish("DLQ_RETRY_PROGRESS", runId, elapsed, Map.of(
                    "broker", a.broker().name(), "summary", l.summary(), "mechanism", a.mechanism()));
            if (l.settled()) {
                l.quarantineAnnounced = true;
                Map<String, Object> p = new LinkedHashMap<>();
                p.put("broker", a.broker().name());
                p.put("summary", l.summary());
                p.put("items", l.items());
                p.put("mechanism", a.mechanism());
                hub.publish("DLQ_QUARANTINED", runId, elapsed, p);
            } else {
                all = false;
            }
        }
        if (all) {
            stopTick();
        }
    }

    private static List<PoisonOrder> generate(String batchId, int badCount, int goodCount) {
        ThreadLocalRandom rnd = ThreadLocalRandom.current();
        List<int[]> spec = new ArrayList<>(); // {quantity, pgTimeout}
        for (int i = 0; i < goodCount; i++) {
            spec.add(new int[]{rnd.nextInt(1, 4), 0});
        }
        for (int i = 0; i < badCount; i++) {
            spec.add(rnd.nextBoolean() ? new int[]{-rnd.nextInt(1, 4), 0} : new int[]{rnd.nextInt(1, 4), 1});
        }
        Collections.shuffle(spec);
        List<PoisonOrder> orders = new ArrayList<>();
        for (int i = 0; i < spec.size(); i++) {
            int qty = spec.get(i)[0];
            orders.add(new PoisonOrder(batchId, String.format("ORD-%04d", 1001 + i), "prod_limited_01",
                    qty, qty * PoisonOrder.UNIT_PRICE, spec.get(i)[1] == 1));
        }
        return orders;
    }

    public synchronized Map<String, Object> replay() throws Exception {
        if (ledgers.isEmpty()) {
            throw new IllegalStateException("Inject poison messages first: the DLQs are empty");
        }
        String runId = Ids.newRunId();
        String replayId = Ids.newReplayId();
        long start = System.nanoTime();
        Set<String> stillDown = ConcurrentHashMap.newKeySet();
        Set<String> decided = ConcurrentHashMap.newKeySet();

        List<CompletableFuture<Map<String, Object>>> futures = new ArrayList<>();
        for (PoisonAdapter a : adapters) {
            PoisonLedger l = ledgers.get(a.broker());
            futures.add(CompletableFuture.supplyAsync(() -> {
                try {
                    return replayOne(a, l, replayId, stillDown, decided);
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            }, replayPool));
        }
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("runId", runId);
        response.put("replayId", replayId);
        List<Map<String, Object>> perBroker = new ArrayList<>();
        // Each broker's DLQ_REPLAY_COMPLETED goes out as soon as that broker is done.
        for (CompletableFuture<Map<String, Object>> f : futures) {
            Map<String, Object> p = f.get(60, TimeUnit.SECONDS);
            hub.publish("DLQ_REPLAY_COMPLETED", runId, (System.nanoTime() - start) / 1_000_000, p);
            perBroker.add(Map.of("broker", p.get("broker"), "recoveredCount", p.get("recoveredCount"),
                    "stillFailedCount", p.get("stillFailedCount")));
        }
        response.put("brokers", perBroker);
        return response;
    }

    private Map<String, Object> replayOne(PoisonAdapter a, PoisonLedger l, String replayId,
                                          Set<String> stillDown, Set<String> decided) throws Exception {
        List<PoisonOrder> drained = a.drainDlq();
        List<Map<String, Object>> results = new ArrayList<>();
        for (PoisonOrder order : drained) {
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("dlqId", order.dlqId());
            r.put("orderId", order.orderId());
            PoisonOrder fixed;
            String note;
            if (order.quantity() <= 0) {
                fixed = order.sanitized();
                note = "Sanitized quantity to 1 and re-published to main queue";
            } else {
                synchronized (decided) {
                    if (decided.add(order.orderId()) && ThreadLocalRandom.current().nextDouble() < PG_STILL_DOWN_ON_REPLAY) {
                        stillDown.add(order.orderId());
                    }
                }
                fixed = stillDown.contains(order.orderId()) ? null : order.pgRecovered();
                note = fixed == null ? "Payment gateway still timing out; kept in DLQ"
                        : "Payment gateway reachable again; re-published to main queue";
            }
            if (fixed != null && order.batchId().equals(l.batchId)) {
                l.markRecovering(order);
                a.republish(fixed, replayId);
                r.put("status", "RECOVERED");
            } else {
                a.returnToDlq(order);
                l.markStillFailed(order);
                r.put("status", "STILL_FAILED");
            }
            r.put("note", note);
            results.add(r);
        }
        // Wait until the broker's consumer has really processed the re-published orders.
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(15);
        while (!l.awaitingRecovery.isEmpty() && System.nanoTime() < deadline) {
            Thread.sleep(20);
        }
        for (Map<String, Object> r : results) {
            if ("RECOVERED".equals(r.get("status"))) {
                String at = l.recoveredAt.get((String) r.get("orderId"));
                if (at == null) {
                    r.put("status", "STILL_FAILED");
                    r.put("note", "Re-published but not confirmed by the consumer within 15s");
                } else {
                    r.put("recoveredAt", at);
                }
            }
        }
        int recovered = (int) results.stream().filter(r -> "RECOVERED".equals(r.get("status"))).count();
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("broker", a.broker().name());
        p.put("replayId", replayId);
        p.put("totalCount", results.size());
        p.put("recoveredCount", recovered);
        p.put("stillFailedCount", results.size() - recovered);
        p.put("remainingDlqCount", a.dlqDepth());
        p.put("summary", l.summary());
        p.put("results", results);
        p.put("mechanism", a.mechanism());
        return p;
    }

    public Map<String, Object> snapshot() {
        List<Map<String, Object>> brokers = new ArrayList<>();
        for (PoisonAdapter a : adapters) {
            PoisonLedger l = ledgers.get(a.broker());
            Map<String, Object> b = new LinkedHashMap<>();
            b.put("broker", a.broker().name());
            b.put("runId", l == null ? null : l.runId);
            b.put("summary", l == null ? null : l.summary());
            b.put("dlqDepth", a.dlqDepth());
            b.put("items", l == null ? List.of() : l.items());
            b.put("mechanism", a.mechanism());
            brokers.add(b);
        }
        return Map.of("brokers", brokers);
    }

    public synchronized void reset() {
        stopTick();
        ledgers.clear();
        for (PoisonAdapter a : adapters) {
            try {
                a.reset();
            } catch (Exception e) {
                log.warn("{} poison reset failed: {}", a.broker(), e.toString());
            }
        }
    }

    private void stopTick() {
        ScheduledFuture<?> t = progressTick;
        if (t != null) {
            t.cancel(false);
        }
    }

}
