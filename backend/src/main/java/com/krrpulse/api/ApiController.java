package com.krrpulse.api;

import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import com.krrpulse.race.BrokerLane;
import com.krrpulse.race.BrokerUnavailableException;
import com.krrpulse.race.ConsumerDelay;
import com.krrpulse.race.Ids;
import com.krrpulse.race.RaceRun;
import com.krrpulse.race.RaceService;
import com.krrpulse.race.RaceTracker;
import com.krrpulse.scenario.PoisonService;
import com.krrpulse.scenario.ReplayService;
import com.krrpulse.scenario.SpikeService;
import com.krrpulse.sse.SseHub;

@RestController
@RequestMapping("/api")
public class ApiController {

    private final SseHub hub;
    private final RaceService race;
    private final RaceTracker tracker;
    private final ConsumerDelay delay;
    private final ReplayService replay;
    private final SpikeService spike;
    private final PoisonService poison;

    public ApiController(SseHub hub, RaceService race, RaceTracker tracker, ConsumerDelay delay,
                         ReplayService replay, SpikeService spike, PoisonService poison) {
        this.hub = hub;
        this.race = race;
        this.tracker = tracker;
        this.delay = delay;
        this.replay = replay;
        this.spike = spike;
        this.poison = poison;
    }

    public record StartRequest(Integer totalCount) {}
    public record DelayRequest(Integer delayMs) {}
    public record ReplayRequest(Integer fromOffset) {}
    public record SpikeRequest(Integer count) {}
    public record PoisonRequest(Integer badCount, Integer goodCount) {}
    public record BenchOrderRequest(String runId, Integer seq) {}

    /** LIVE-mode detection for the frontend. Tries to connect any broker that is not connected yet. */
    @GetMapping("/health")
    public Map<String, Object> health() {
        Map<String, Object> brokers = new LinkedHashMap<>();
        boolean allUp = true;
        for (BrokerLane lane : race.lanes()) {
            boolean up;
            try {
                lane.ensureReady();
                up = lane.isReady();
            } catch (Exception e) {
                up = false;
            }
            allUp &= up;
            brokers.put(lane.broker().name(), up ? "UP" : "DOWN");
        }
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("status", allUp ? "UP" : "DEGRADED");
        body.put("brokers", brokers);
        body.put("consumerDelayMs", delay.get());
        body.put("sseClients", hub.clientCount());
        return body;
    }

    @GetMapping(path = "/events", produces = "text/event-stream")
    public SseEmitter events() {
        return hub.subscribe();
    }

    @PostMapping("/race/start")
    public Map<String, Object> startRace(@RequestBody(required = false) StartRequest req) {
        RaceRun run = race.start(req == null ? null : req.totalCount());
        return Map.of("runId", run.runId, "totalCount", run.total, "consumerDelayMs", run.consumerDelayMs);
    }

    @GetMapping("/race/status")
    public Map<String, Object> raceStatus() {
        return race.status(tracker.current());
    }

    /** k6 load test: open a run whose orders are sent one per request to /api/bench/orders. */
    @PostMapping("/bench/start")
    public Map<String, Object> benchStart(@RequestBody(required = false) StartRequest req) {
        RaceRun run = race.startExternal(req == null ? null : req.totalCount());
        return Map.of("runId", run.runId, "totalCount", run.total, "consumerDelayMs", run.consumerDelayMs);
    }

    @PostMapping("/bench/orders")
    public ResponseEntity<Void> benchOrder(@RequestBody BenchOrderRequest req) {
        race.publishExternal(req.runId(), req.seq() == null ? 0 : req.seq());
        return ResponseEntity.accepted().build();
    }

    @PostMapping("/control/delay")
    public Map<String, Object> setDelay(@RequestBody DelayRequest req) {
        delay.set(req.delayMs() == null ? 0 : req.delayMs());
        RaceRun run = tracker.current();
        String runId = run != null && !run.completed ? run.runId : Ids.newRunId();
        long elapsed = run != null && !run.completed ? run.elapsedMs() : 0;
        hub.publish("CONSUMER_DELAY_CHANGED", runId, elapsed, Map.of("delayMs", delay.get()));
        return Map.of("runId", runId, "delayMs", delay.get());
    }

    @PostMapping("/reset")
    public Map<String, Object> reset() {
        race.reset();
        poison.reset();
        delay.set(0);
        String runId = Ids.newRunId();
        hub.publish("RUN_RESET", runId, 0, Map.of("consumerDelayMs", 0));
        return Map.of("runId", runId);
    }

    /** Re-reads the last race's orders from index fromOffset on all three brokers. */
    @PostMapping("/replay")
    public Map<String, Object> replay(@RequestBody(required = false) ReplayRequest req) {
        int from = req == null || req.fromOffset() == null ? 0 : req.fromOffset();
        return Map.of("runId", replay.replay(from), "fromOffset", from);
    }

    /** Bursts count messages into all three brokers at once. */
    @PostMapping("/spike")
    public Map<String, Object> spike(@RequestBody(required = false) SpikeRequest req) {
        int count = req == null || req.count() == null ? 10_000 : req.count();
        return Map.of("runId", spike.spike(count), "count", count);
    }

    /** Sends the same good and poison orders to all three brokers. */
    @PostMapping("/poison")
    public Map<String, Object> poison(@RequestBody(required = false) PoisonRequest req) throws Exception {
        int bad = req == null || req.badCount() == null ? 50 : req.badCount();
        int good = req == null || req.goodCount() == null ? 150 : req.goodCount();
        return Map.of("runId", poison.inject(bad, good), "badCount", bad, "goodCount", good);
    }

    @PostMapping("/dlq/replay")
    public Map<String, Object> dlqReplay() throws Exception {
        return poison.replay();
    }

    @GetMapping("/dlq")
    public Map<String, Object> dlq() {
        return poison.snapshot();
    }

    @ExceptionHandler(IllegalStateException.class)
    public ResponseEntity<Map<String, Object>> conflict(IllegalStateException e) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", e.getMessage()));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, Object>> badRequest(IllegalArgumentException e) {
        return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
    }

    @ExceptionHandler(BrokerUnavailableException.class)
    public ResponseEntity<Map<String, Object>> unavailable(BrokerUnavailableException e) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(Map.of("error", e.getMessage()));
    }
}
