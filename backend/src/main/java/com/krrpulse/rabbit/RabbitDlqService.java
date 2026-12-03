package com.krrpulse.rabbit;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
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
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import com.krrpulse.race.Ids;
import com.krrpulse.race.ProgressTicker;
import com.krrpulse.race.WorkerPools;
import com.krrpulse.sse.SseHub;
import com.rabbitmq.client.AMQP;
import com.rabbitmq.client.BuiltinExchangeType;
import com.rabbitmq.client.Channel;
import com.rabbitmq.client.Connection;
import com.rabbitmq.client.DefaultConsumer;
import com.rabbitmq.client.Envelope;
import com.rabbitmq.client.GetResponse;

/**
 * Poison-message demo. The order queue is declared with a dead-letter exchange: a consumer that
 * fails an order retries it up to 3 times (re-publish with an x-retry-count header and backoff),
 * then rejects it with requeue=false so RabbitMQ itself routes it to the DLQ. DLQ replay drains the
 * DLQ, fixes what can be fixed and re-publishes to the main queue.
 *
 * The payment gateway is simulated: a PG_TIMEOUT order makes a call that sleeps past the client
 * timeout. During DLQ replay the gateway is treated as back up, except for a 10% chance per order
 * that it still times out, so some orders stay quarantined.
 */
@Service
public class RabbitDlqService {

    private static final Logger log = LoggerFactory.getLogger(RabbitDlqService.class);

    static final String QUEUE = "krr.dlq-demo.orders";
    static final String DLX = "krr.dlq-demo.dlx";
    static final String DLQ = "krr.dlq-demo.dlq";
    static final String RETRY_HEADER = "x-retry-count";
    static final String REPLAY_HEADER = "x-replay-id";
    static final int MAX_RETRY = 3;
    static final long PG_TIMEOUT_MS = 80;
    static final double PG_STILL_DOWN_ON_REPLAY = 0.10;

    private final RabbitConnections connections;
    private final ProgressTicker ticker;
    private final SseHub hub;
    private final ExecutorService workers = WorkerPools.fixed("rabbit-dlq-worker", 8);

    private volatile Connection connection;
    private volatile Channel channel; // guarded by synchronized(channel) for publish/ack

    private volatile Batch batch;
    private final Map<String, Map<String, Object>> dlqItems = Collections.synchronizedMap(new LinkedHashMap<>());

    public RabbitDlqService(RabbitConnections connections, ProgressTicker ticker, SseHub hub) {
        this.connections = connections;
        this.ticker = ticker;
        this.hub = hub;
    }

    /** Per-batch counters. */
    static final class Batch {
        final String runId;
        final String batchId;
        final int total;
        final long startNanos = System.nanoTime();
        final AtomicInteger success = new AtomicInteger();
        final AtomicInteger dlq = new AtomicInteger();
        final Set<String> retrying = ConcurrentHashMap.newKeySet();
        final Map<String, AtomicInteger> reasons = new ConcurrentHashMap<>();
        volatile boolean quarantineAnnounced;
        // replay bookkeeping
        volatile Set<String> awaitingRecovery = ConcurrentHashMap.newKeySet();
        final Map<String, String> recoveredAt = new ConcurrentHashMap<>();

        Batch(String runId, String batchId, int total) {
            this.runId = runId;
            this.batchId = batchId;
            this.total = total;
            reasons.put("NEGATIVE_QUANTITY", new AtomicInteger());
            reasons.put("PG_TIMEOUT", new AtomicInteger());
        }

        long elapsedMs() {
            return (System.nanoTime() - startNanos) / 1_000_000;
        }
    }

    public synchronized void ensureReady() throws Exception {
        if (connection != null && connection.isOpen() && channel != null && channel.isOpen()) {
            return;
        }
        connection = connections.connect("krr-dlq-demo");
        Channel ch = connection.createChannel();
        ch.exchangeDeclare(DLX, BuiltinExchangeType.DIRECT, true);
        ch.queueDeclare(DLQ, true, false, false, null);
        ch.queueBind(DLQ, DLX, DLQ);
        Map<String, Object> args = new HashMap<>();
        args.put("x-dead-letter-exchange", DLX);
        args.put("x-dead-letter-routing-key", DLQ);
        ch.queueDeclare(QUEUE, true, false, false, args);
        ch.basicQos(32);
        ch.basicConsume(QUEUE, false, "krr-dlq-demo-consumer", new DefaultConsumer(ch) {
            @Override
            public void handleDelivery(String tag, Envelope env, AMQP.BasicProperties props, byte[] body) {
                workers.execute(() -> handle(env.getDeliveryTag(), props, body));
            }
        });
        channel = ch;
    }

    // ---------------------------------------------------------------- poison batch

    public String injectPoison(int badCount, int goodCount) throws Exception {
        if (badCount < 0 || goodCount < 0 || badCount + goodCount == 0 || badCount + goodCount > 10_000) {
            throw new IllegalArgumentException("badCount + goodCount must be between 1 and 10000");
        }
        ensureReady();
        purgeQueues();
        String runId = Ids.newRunId();
        Batch b = new Batch(runId, "b" + Long.toHexString(System.nanoTime()), badCount + goodCount);
        batch = b;

        List<PoisonOrder> orders = new ArrayList<>();
        ThreadLocalRandom rnd = ThreadLocalRandom.current();
        for (int i = 0; i < goodCount; i++) {
            int qty = rnd.nextInt(1, 4);
            orders.add(new PoisonOrder(b.batchId, null, "prod_limited_01", qty, qty * PoisonOrder.UNIT_PRICE, false));
        }
        for (int i = 0; i < badCount; i++) {
            if (rnd.nextBoolean()) {
                int qty = -rnd.nextInt(1, 4);
                orders.add(new PoisonOrder(b.batchId, null, "prod_limited_01", qty, qty * PoisonOrder.UNIT_PRICE, false));
            } else {
                int qty = rnd.nextInt(1, 4);
                orders.add(new PoisonOrder(b.batchId, null, "prod_limited_01", qty, qty * PoisonOrder.UNIT_PRICE, true));
            }
        }
        Collections.shuffle(orders);

        ScheduledFuture<?>[] progress = new ScheduledFuture<?>[1];
        progress[0] = ticker.every(() -> {
            if (batch != b || b.quarantineAnnounced) {
                progress[0].cancel(false);
                return;
            }
            hub.publish("DLQ_RETRY_PROGRESS", b.runId, b.elapsedMs(), Map.of("broker", "RABBITMQ", "summary", summary(b)));
            if (b.success.get() + b.dlq.get() >= b.total) {
                b.quarantineAnnounced = true;
                progress[0].cancel(false);
                announceQuarantine(b);
            }
        });

        for (int i = 0; i < orders.size(); i++) {
            PoisonOrder o = orders.get(i);
            PoisonOrder withId = new PoisonOrder(o.batchId(), String.format("ORD-%04d", 1001 + i), o.productId(),
                    o.quantity(), o.amount(), o.pgTimeout());
            publish(QUEUE, withId, 0, null);
        }
        return runId;
    }

    private void announceQuarantine(Batch b) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("broker", "RABBITMQ");
        p.put("summary", summary(b));
        p.put("items", currentItems());
        hub.publish("DLQ_QUARANTINED", b.runId, b.elapsedMs(), p);
    }

    // ---------------------------------------------------------------- consumer

    private void handle(long deliveryTag, AMQP.BasicProperties props, byte[] body) {
        PoisonOrder order;
        try {
            order = PoisonOrder.decode(new String(body, StandardCharsets.UTF_8));
        } catch (Exception e) {
            reject(deliveryTag);
            return;
        }
        Batch b = batch;
        if (b == null || !b.batchId.equals(order.batchId())) {
            ack(deliveryTag); // stale
            return;
        }
        int retry = header(props, RETRY_HEADER);
        try {
            process(order);
            b.retrying.remove(order.orderId());
            b.success.incrementAndGet();
            if (props != null && props.getHeaders() != null && props.getHeaders().containsKey(REPLAY_HEADER)) {
                b.recoveredAt.put(order.orderId(), Instant.now().toString());
                b.awaitingRecovery.remove(order.orderId());
            }
            ack(deliveryTag);
        } catch (OrderFailure failure) {
            if (retry < MAX_RETRY) {
                // Retry with backoff: re-publish with retry+1, then ack the failed delivery.
                b.retrying.add(order.orderId());
                long backoffMs = 40L * (retry + 1);
                ticker.scheduler().schedule(() -> publish(QUEUE, order, retry + 1, null), backoffMs, TimeUnit.MILLISECONDS);
                ack(deliveryTag);
            } else {
                // Retries exhausted: reject without requeue, so the broker dead-letters it via the DLX.
                b.retrying.remove(order.orderId());
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("dlqId", "dlq_" + order.orderId().toLowerCase().replace("-", "_"));
                item.put("orderId", order.orderId());
                item.put("status", "QUARANTINED");
                item.put("reasonCode", failure.code);
                item.put("reasonLabel", failure.label);
                item.put("errorMessage", failure.getMessage());
                item.put("retryCount", retry);
                item.put("maxRetry", MAX_RETRY);
                item.put("quarantinedAt", Instant.now().toString());
                item.put("rawPayload", order.rawPayload());
                dlqItems.put(order.orderId(), item);
                b.reasons.get(failure.code).incrementAndGet();
                b.dlq.incrementAndGet();
                b.awaitingRecovery.remove(order.orderId());
                reject(deliveryTag);
            }
        }
    }

    private void process(PoisonOrder order) throws OrderFailure {
        if (order.quantity() <= 0) {
            throw new OrderFailure("NEGATIVE_QUANTITY", "음수 수량",
                    "Order quantity must be greater than 0 (received: " + order.quantity() + ")");
        }
        // Simulated payment gateway call with a client-side timeout.
        // The fake gateway answers after 2ms, or after 3x the timeout when it is "down". It uses a
        // timer instead of a sleeping thread, so slow calls never delay healthy ones.
        long responseMs = order.pgTimeout() ? PG_TIMEOUT_MS * 3 : 2;
        CompletableFuture<Void> call = CompletableFuture.runAsync(() -> { },
                CompletableFuture.delayedExecutor(responseMs, TimeUnit.MILLISECONDS));
        try {
            call.get(PG_TIMEOUT_MS, TimeUnit.MILLISECONDS);
        } catch (TimeoutException e) {
            throw new OrderFailure("PG_TIMEOUT", "PG 결제 타임아웃",
                    "Payment gateway did not respond within " + PG_TIMEOUT_MS + "ms");
        } catch (Exception e) {
            throw new OrderFailure("PG_TIMEOUT", "PG 결제 타임아웃", e.toString());
        }
    }

    static final class OrderFailure extends Exception {
        final String code;
        final String label;

        OrderFailure(String code, String label, String message) {
            super(message);
            this.code = code;
            this.label = label;
        }
    }

    // ---------------------------------------------------------------- DLQ replay

    public Map<String, Object> replayDlq() throws Exception {
        ensureReady();
        Batch b = batch;
        if (b == null) {
            throw new IllegalStateException("Inject poison messages first: the DLQ is empty");
        }
        String runId = Ids.newRunId();
        String replayId = Ids.newReplayId();
        long start = System.nanoTime();

        List<Map<String, Object>> results = new ArrayList<>();
        List<String> recovering = new ArrayList<>();
        int total = 0;
        int stillFailed = 0;
        // Drain first (unacked deliveries are not handed out again), then decide per order, so an
        // order that goes back into the DLQ is not picked up twice by this loop.
        List<GetResponse> drained = new ArrayList<>();
        while (true) {
            GetResponse r;
            synchronized (channel) {
                r = channel.basicGet(DLQ, false);
            }
            if (r == null) {
                break;
            }
            drained.add(r);
        }
        for (GetResponse r : drained) {
            total++;
            PoisonOrder order = PoisonOrder.decode(new String(r.getBody(), StandardCharsets.UTF_8));
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("dlqId", "dlq_" + order.orderId().toLowerCase().replace("-", "_"));
            result.put("orderId", order.orderId());
            PoisonOrder fixed = null;
            String note;
            if (order.quantity() <= 0) {
                fixed = order.sanitized();
                note = "Sanitized quantity to 1 and re-published to main queue";
            } else if (ThreadLocalRandom.current().nextDouble() >= PG_STILL_DOWN_ON_REPLAY) {
                fixed = order.pgRecovered();
                note = "Payment gateway reachable again; re-published to main queue";
            } else {
                note = "Payment gateway still timing out; kept in DLQ";
            }
            if (fixed != null) {
                b.awaitingRecovery.add(order.orderId());
                recovering.add(order.orderId());
                b.dlq.decrementAndGet();
                b.reasons.get(order.quantity() <= 0 ? "NEGATIVE_QUANTITY" : "PG_TIMEOUT").decrementAndGet();
                dlqItems.remove(order.orderId());
                publish(QUEUE, fixed, 0, replayId);
                result.put("status", "RECOVERED");
            } else {
                stillFailed++;
                publish(DLQ, order, MAX_RETRY, null); // back into the DLQ queue
                Map<String, Object> item = dlqItems.get(order.orderId());
                if (item != null) {
                    item.put("status", "QUARANTINED");
                    item.put("quarantinedAt", Instant.now().toString());
                }
                result.put("status", "STILL_FAILED");
            }
            result.put("note", note);
            results.add(result);
            synchronized (channel) {
                channel.basicAck(r.getEnvelope().getDeliveryTag(), false);
            }
        }

        // Wait until the main consumer has actually processed the re-published orders.
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(15);
        while (!b.awaitingRecovery.isEmpty() && System.nanoTime() < deadline) {
            sleep(20);
        }
        for (Map<String, Object> result : results) {
            if ("RECOVERED".equals(result.get("status"))) {
                String at = b.recoveredAt.get((String) result.get("orderId"));
                if (at == null) {
                    result.put("status", "STILL_FAILED");
                    result.put("note", "Re-published but not confirmed by the consumer within 15s");
                } else {
                    result.put("recoveredAt", at);
                }
            }
        }
        int recovered = (int) results.stream().filter(r -> "RECOVERED".equals(r.get("status"))).count();

        Map<String, Object> p = new LinkedHashMap<>();
        p.put("replayId", replayId);
        p.put("totalCount", total);
        p.put("recoveredCount", recovered);
        p.put("stillFailedCount", total - recovered);
        p.put("remainingDlqCount", dlqDepth());
        p.put("summary", summary(b));
        p.put("results", results);
        hub.publish("DLQ_REPLAY_COMPLETED", runId, (System.nanoTime() - start) / 1_000_000, p);

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("runId", runId);
        response.put("replayId", replayId);
        response.put("totalCount", total);
        response.put("recoveredCount", recovered);
        response.put("stillFailedCount", total - recovered);
        return response;
    }

    // ---------------------------------------------------------------- helpers

    public Map<String, Object> dlqSnapshot() {
        Map<String, Object> p = new LinkedHashMap<>();
        Batch b = batch;
        p.put("broker", "RABBITMQ");
        p.put("runId", b == null ? null : b.runId);
        p.put("summary", b == null ? null : summary(b));
        p.put("dlqDepth", dlqDepth());
        p.put("items", currentItems());
        return p;
    }

    private List<Map<String, Object>> currentItems() {
        synchronized (dlqItems) {
            return new ArrayList<>(dlqItems.values());
        }
    }

    private Map<String, Object> summary(Batch b) {
        Map<String, Object> s = new LinkedHashMap<>();
        s.put("successCount", b.success.get());
        s.put("retryingCount", b.retrying.size());
        s.put("dlqCount", b.dlq.get());
        Map<String, Object> reasons = new LinkedHashMap<>();
        reasons.put("NEGATIVE_QUANTITY", b.reasons.get("NEGATIVE_QUANTITY").get());
        reasons.put("PG_TIMEOUT", b.reasons.get("PG_TIMEOUT").get());
        s.put("reasonBreakdown", reasons);
        return s;
    }

    public void reset() {
        batch = null;
        dlqItems.clear();
        try {
            if (channel != null && channel.isOpen()) {
                purgeQueues();
            }
        } catch (Exception e) {
            log.warn("DLQ demo purge failed: {}", e.toString());
        }
    }

    private void purgeQueues() throws Exception {
        synchronized (channel) {
            channel.queuePurge(QUEUE);
            channel.queuePurge(DLQ);
        }
        dlqItems.clear();
    }

    private long dlqDepth() {
        try {
            synchronized (channel) {
                return channel.queueDeclarePassive(DLQ).getMessageCount();
            }
        } catch (Exception e) {
            return -1;
        }
    }

    private void publish(String queue, PoisonOrder order, int retry, String replayId) {
        Map<String, Object> headers = new HashMap<>();
        headers.put(RETRY_HEADER, retry);
        if (replayId != null) {
            headers.put(REPLAY_HEADER, replayId);
        }
        AMQP.BasicProperties props = new AMQP.BasicProperties.Builder()
                .contentType("text/plain").deliveryMode(2).headers(headers).build();
        synchronized (channel) {
            try {
                channel.basicPublish("", queue, props, order.encode().getBytes(StandardCharsets.UTF_8));
            } catch (Exception e) {
                log.warn("publish to {} failed: {}", queue, e.toString());
            }
        }
    }

    private void ack(long tag) {
        synchronized (channel) {
            try {
                channel.basicAck(tag, false);
            } catch (Exception e) {
                log.debug("ack failed: {}", e.toString());
            }
        }
    }

    private void reject(long tag) {
        synchronized (channel) {
            try {
                channel.basicReject(tag, false);
            } catch (Exception e) {
                log.debug("reject failed: {}", e.toString());
            }
        }
    }

    private static int header(AMQP.BasicProperties props, String name) {
        if (props == null || props.getHeaders() == null) {
            return 0;
        }
        Object v = props.getHeaders().get(name);
        return v instanceof Number n ? n.intValue() : 0;
    }

    private static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
