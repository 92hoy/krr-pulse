package com.krrpulse.kafka;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.ConsumerRecords;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.TopicPartition;
import org.apache.kafka.common.header.Header;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import com.krrpulse.race.Broker;
import com.krrpulse.race.ProgressTicker;
import com.krrpulse.race.WorkerPools;
import com.krrpulse.scenario.PoisonAdapter;
import com.krrpulse.scenario.PoisonLedger;
import com.krrpulse.scenario.PoisonOrder;

import jakarta.annotation.PreDestroy;

/**
 * Kafka has no built-in dead-lettering, so the consumer does it: a failed order is produced to a
 * retry topic (with an {@code x-retry-count} header) after a backoff, and after 3 retries to the
 * dead-letter topic {@code krr.poison.orders.DLT}. The consumer reads the main and retry topics.
 */
@Component
public class KafkaPoison implements PoisonAdapter {

    private static final Logger log = LoggerFactory.getLogger(KafkaPoison.class);

    static final String TOPIC = "krr.poison.orders";
    static final String RETRY = "krr.poison.orders.retry";
    static final String DLT = "krr.poison.orders.DLT";
    static final String RETRY_HEADER = "x-retry-count";
    static final String REPLAY_HEADER = "x-replay-id";

    private final KafkaLane lane;
    private final ProgressTicker ticker;
    private final ExecutorService workers = WorkerPools.fixed("kafka-poison", 8);
    private final AtomicBoolean running = new AtomicBoolean();

    private volatile PoisonLedger ledger;
    private volatile KafkaConsumer<String, String> consumer;
    private volatile long dltCursor = -1; // first DLT offset not yet taken out by a replay

    public KafkaPoison(KafkaLane lane, ProgressTicker ticker) {
        this.lane = lane;
        this.ticker = ticker;
    }

    @Override
    public Broker broker() {
        return Broker.KAFKA;
    }

    @Override
    public String mechanism() {
        return "retry 토픽 → " + DLT + " (컨슈머가 직접 전송)";
    }

    @Override
    public synchronized void ensureReady() throws Exception {
        if (running.get()) {
            return;
        }
        lane.ensureReady();
        KafkaLane.ensureTopics(lane.bootstrap(), Map.of(TOPIC, 1, RETRY, 1, DLT, 1));
        Properties cp = KafkaLane.consumerProps(lane.bootstrap());
        cp.put("client.id", "krr-poison");
        KafkaConsumer<String, String> c = new KafkaConsumer<>(cp);
        List<TopicPartition> tps = List.of(new TopicPartition(TOPIC, 0), new TopicPartition(RETRY, 0));
        c.assign(tps);
        c.seekToEnd(tps);
        tps.forEach(c::position);
        consumer = c;
        dltCursor = dltEnd();
        running.set(true);
        WorkerPools.daemon("kafka-poison-consumer", () -> pollLoop(c)).start();
    }

    private void pollLoop(KafkaConsumer<String, String> c) {
        try {
            while (running.get()) {
                ConsumerRecords<String, String> records = c.poll(Duration.ofMillis(20));
                if (records.isEmpty()) {
                    continue;
                }
                CountDownLatch done = new CountDownLatch(records.count());
                for (ConsumerRecord<String, String> rec : records) {
                    workers.execute(() -> {
                        try {
                            handle(rec);
                        } finally {
                            done.countDown();
                        }
                    });
                }
                done.await();
            }
        } catch (Exception e) {
            if (running.get()) {
                log.error("Kafka poison consumer stopped", e);
                running.set(false);
            }
        } finally {
            try {
                c.close(Duration.ofSeconds(1));
            } catch (Exception ignored) {
            }
        }
    }

    private void handle(ConsumerRecord<String, String> rec) {
        PoisonLedger l = ledger;
        if (l == null) {
            return;
        }
        PoisonOrder order = PoisonOrder.decode(rec.value());
        int retry = intHeader(rec, RETRY_HEADER);
        boolean replay = rec.headers().lastHeader(REPLAY_HEADER) != null;
        switch (l.handle(order, retry, replay)) {
            case SUCCESS, STALE -> { }
            case RETRY -> ticker.scheduler().schedule(() -> send(RETRY, order, retry + 1, null),
                    PoisonLedger.backoffMs(retry), TimeUnit.MILLISECONDS);
            case QUARANTINE -> send(DLT, order, retry, null);
        }
    }

    @Override
    public void start(PoisonLedger l, List<PoisonOrder> orders) throws Exception {
        // Old records are ignored by batchId; skip whatever is left in the DLT from earlier batches.
        dltCursor = dltEnd();
        ledger = l;
        for (PoisonOrder o : orders) {
            send(TOPIC, o, 0, null);
        }
        lane.producer().flush();
    }

    @Override
    public List<PoisonOrder> drainDlq() throws Exception {
        long end = dltEnd();
        List<PoisonOrder> orders = new ArrayList<>();
        if (end <= dltCursor) {
            return orders;
        }
        TopicPartition tp = new TopicPartition(DLT, 0);
        Properties cp = KafkaLane.consumerProps(lane.bootstrap());
        cp.put("client.id", "krr-dlt-replay");
        try (KafkaConsumer<String, String> c = new KafkaConsumer<>(cp)) {
            c.assign(List.of(tp));
            c.seek(tp, dltCursor);
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
            while (c.position(tp) < end && System.nanoTime() < deadline) {
                for (ConsumerRecord<String, String> r : c.poll(Duration.ofMillis(50))) {
                    if (r.offset() < end) {
                        orders.add(PoisonOrder.decode(r.value()));
                    }
                }
            }
        }
        dltCursor = end;
        return orders;
    }

    @Override
    public void republish(PoisonOrder order, String replayId) {
        send(TOPIC, order, 0, replayId);
        lane.producer().flush();
    }

    @Override
    public void returnToDlq(PoisonOrder order) {
        send(DLT, order, PoisonLedger.MAX_RETRY, null);
        lane.producer().flush();
    }

    @Override
    public long dlqDepth() {
        try {
            return Math.max(0, dltEnd() - dltCursor);
        } catch (Exception e) {
            return -1;
        }
    }

    @Override
    public void reset() {
        ledger = null;
        try {
            if (running.get()) {
                dltCursor = dltEnd();
            }
        } catch (Exception e) {
            log.warn("reset failed: {}", e.toString());
        }
    }

    private long dltEnd() {
        Properties cp = KafkaLane.consumerProps(lane.bootstrap());
        cp.put("client.id", "krr-dlt-offsets");
        try (KafkaConsumer<String, String> c = new KafkaConsumer<>(cp)) {
            TopicPartition tp = new TopicPartition(DLT, 0);
            return c.endOffsets(List.of(tp)).get(tp);
        }
    }

    private void send(String topic, PoisonOrder order, int retry, String replayId) {
        ProducerRecord<String, String> rec = new ProducerRecord<>(topic, order.orderId(), order.encode());
        rec.headers().add(RETRY_HEADER, Integer.toString(retry).getBytes(StandardCharsets.UTF_8));
        if (replayId != null) {
            rec.headers().add(REPLAY_HEADER, replayId.getBytes(StandardCharsets.UTF_8));
        }
        lane.producer().send(rec);
    }

    private static int intHeader(ConsumerRecord<String, String> rec, String name) {
        Header h = rec.headers().lastHeader(name);
        if (h == null) {
            return 0;
        }
        try {
            return Integer.parseInt(new String(h.value(), StandardCharsets.UTF_8));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    @PreDestroy
    public void close() {
        running.set(false);
        KafkaConsumer<String, String> c = consumer;
        if (c != null) {
            c.wakeup();
        }
        workers.shutdownNow();
    }
}
