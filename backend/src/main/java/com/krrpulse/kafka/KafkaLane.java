package com.krrpulse.kafka;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import org.apache.kafka.clients.admin.Admin;
import org.apache.kafka.clients.admin.AdminClientConfig;
import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.ConsumerRecords;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.apache.kafka.clients.producer.ProducerConfig;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.TopicPartition;
import org.apache.kafka.common.errors.TopicExistsException;
import org.apache.kafka.common.errors.WakeupException;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.apache.kafka.common.serialization.StringSerializer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import com.krrpulse.race.Broker;
import com.krrpulse.race.BrokerLane;
import com.krrpulse.race.ConsumerDelay;
import com.krrpulse.race.LaneMetrics;
import com.krrpulse.race.OrderMessage;
import com.krrpulse.race.RaceRun;
import com.krrpulse.race.RaceSettings;
import com.krrpulse.race.RaceTracker;
import com.krrpulse.race.WorkerPools;

import jakarta.annotation.PreDestroy;

/**
 * Kafka lane: producer with acks=1 (idempotence off) into a 3-partition topic, and a consumer in
 * group {@code krr-race} that processes each poll batch on a worker pool and then commits offsets.
 * The producer records where every order landed (partition, offset) so the replay card can seek back.
 */
@Component
public class KafkaLane implements BrokerLane {

    private static final Logger log = LoggerFactory.getLogger(KafkaLane.class);
    public static final String GROUP = "krr-race";

    private final String bootstrap;
    private final String topic;
    private final int partitions;
    private final RaceTracker tracker;
    private final ConsumerDelay delay;
    private final ExecutorService workers;

    private volatile KafkaProducer<String, String> producer;
    private volatile Thread consumerThread;
    private volatile KafkaConsumer<String, String> consumer;
    private volatile CountDownLatch seekToEndRequest;
    private final AtomicBoolean running = new AtomicBoolean();

    /** Offset map of the latest run, for offset replay. */
    private volatile OffsetLog offsetLog;

    public KafkaLane(@Value("${krr.kafka.bootstrap-servers}") String bootstrap,
                     @Value("${krr.kafka.race-topic}") String topic,
                     @Value("${krr.kafka.partitions}") int partitions,
                     RaceTracker tracker, ConsumerDelay delay, RaceSettings settings) {
        this.bootstrap = bootstrap;
        this.topic = topic;
        this.partitions = partitions;
        this.tracker = tracker;
        this.delay = delay;
        this.workers = WorkerPools.fixed("kafka-consume", settings.consumerConcurrency);
    }

    @Override
    public Broker broker() {
        return Broker.KAFKA;
    }

    @Override
    public boolean isReady() {
        return producer != null && running.get();
    }

    @Override
    public synchronized void ensureReady() throws Exception {
        if (isReady()) {
            return;
        }
        ensureTopics(bootstrap, Map.of(topic, partitions));
        if (producer == null) {
            Properties pp = new Properties();
            pp.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, bootstrap);
            pp.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
            pp.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
            pp.put(ProducerConfig.ACKS_CONFIG, "1");
            pp.put(ProducerConfig.ENABLE_IDEMPOTENCE_CONFIG, false);
            pp.put(ProducerConfig.LINGER_MS_CONFIG, 2);
            pp.put(ProducerConfig.MAX_BLOCK_MS_CONFIG, 5000);
            producer = new KafkaProducer<>(pp);
        }
        startConsumer();
    }

    private void startConsumer() throws InterruptedException {
        Properties cp = consumerProps(bootstrap);
        cp.put(ConsumerConfig.GROUP_ID_CONFIG, GROUP);
        KafkaConsumer<String, String> c = new KafkaConsumer<>(cp);
        List<TopicPartition> tps = new ArrayList<>();
        for (int p = 0; p < partitions; p++) {
            tps.add(new TopicPartition(topic, p));
        }
        // Manual assignment: no rebalance pause before the first race.
        c.assign(tps);
        c.seekToEnd(tps);
        tps.forEach(c::position);
        consumer = c;
        running.set(true);
        CountDownLatch started = new CountDownLatch(1);
        consumerThread = WorkerPools.daemon("kafka-race-consumer", () -> {
            started.countDown();
            pollLoop(c);
        });
        consumerThread.start();
        started.await();
    }

    /** Creates the topics that do not exist yet (replication factor 1, single local broker). */
    public static void ensureTopics(String bootstrap, Map<String, Integer> topics) throws Exception {
        Properties ap = new Properties();
        ap.put(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, bootstrap);
        ap.put(AdminClientConfig.REQUEST_TIMEOUT_MS_CONFIG, 5000);
        ap.put(AdminClientConfig.DEFAULT_API_TIMEOUT_MS_CONFIG, 8000);
        try (Admin admin = Admin.create(ap)) {
            for (Map.Entry<String, Integer> t : topics.entrySet()) {
                try {
                    admin.createTopics(List.of(new NewTopic(t.getKey(), t.getValue(), (short) 1))).all().get(8, TimeUnit.SECONDS);
                    log.info("Created topic {} ({} partitions)", t.getKey(), t.getValue());
                } catch (Exception e) {
                    if (!(e.getCause() instanceof TopicExistsException)) {
                        throw e;
                    }
                }
            }
        }
    }

    public KafkaProducer<String, String> producer() {
        return producer;
    }

    public static Properties consumerProps(String bootstrap) {
        Properties cp = new Properties();
        cp.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, bootstrap);
        cp.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        cp.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        cp.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, false);
        cp.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "latest");
        cp.put(ConsumerConfig.MAX_POLL_RECORDS_CONFIG, 500);
        cp.put(ConsumerConfig.FETCH_MAX_WAIT_MS_CONFIG, 10);
        return cp;
    }

    private void pollLoop(KafkaConsumer<String, String> c) {
        try {
            while (running.get()) {
                CountDownLatch seekReq = seekToEndRequest;
                if (seekReq != null) {
                    Set<TopicPartition> assigned = c.assignment();
                    c.seekToEnd(assigned);
                    assigned.forEach(c::position);
                    c.commitSync();
                    seekToEndRequest = null;
                    seekReq.countDown();
                }
                ConsumerRecords<String, String> records = c.poll(Duration.ofMillis(20));
                if (records.isEmpty()) {
                    continue;
                }
                CountDownLatch done = new CountDownLatch(records.count());
                for (ConsumerRecord<String, String> rec : records) {
                    workers.execute(() -> {
                        try {
                            OrderMessage msg = OrderMessage.decode(rec.value());
                            if (tracker.isCurrent(msg)) {
                                delay.apply();
                                tracker.onProcessed(Broker.KAFKA, msg);
                            }
                        } finally {
                            done.countDown();
                        }
                    });
                }
                done.await();
                c.commitAsync();
            }
        } catch (WakeupException | InterruptedException e) {
            // shutting down
        } catch (Exception e) {
            log.error("Kafka race consumer stopped", e);
            running.set(false);
        } finally {
            try {
                c.close(Duration.ofSeconds(2));
            } catch (Exception ignored) {
            }
        }
    }

    @Override
    public void purge() throws InterruptedException {
        CountDownLatch req = new CountDownLatch(1);
        seekToEndRequest = req;
        if (!req.await(30, TimeUnit.SECONDS)) {
            throw new IllegalStateException("Kafka consumer did not skip old backlog in time");
        }
    }

    @Override
    public void publish(RaceRun run, LaneMetrics lane, OrderMessage msg) {
        OffsetLog logRef = offsetLogFor(run);
        try {
            producer.send(new ProducerRecord<>(topic, msg.orderId(), msg.encode()), (md, ex) -> {
                if (ex != null) {
                    lane.publishFailed.incrementAndGet();
                    return;
                }
                logRef.record(msg.seq(), md.partition(), md.offset());
                lane.published.incrementAndGet();
            });
        } catch (Exception e) {
            lane.publishFailed.incrementAndGet();
        }
    }

    private OffsetLog offsetLogFor(RaceRun run) {
        OffsetLog current = offsetLog;
        if (current == null || !current.runId.equals(run.runId)) {
            synchronized (this) {
                current = offsetLog;
                if (current == null || !current.runId.equals(run.runId)) {
                    current = new OffsetLog(run.runId, run.total);
                    offsetLog = current;
                }
            }
        }
        return current;
    }

    public OffsetLog lastOffsetLog() {
        return offsetLog;
    }

    public String bootstrap() {
        return bootstrap;
    }

    public String topic() {
        return topic;
    }

    @PreDestroy
    public void close() {
        running.set(false);
        KafkaConsumer<String, String> c = consumer;
        if (c != null) {
            c.wakeup();
        }
        if (producer != null) {
            producer.close(Duration.ofSeconds(2));
        }
        workers.shutdownNow();
    }

    /** Where each order of a run was written: seq -> (partition, offset). */
    public static final class OffsetLog {
        public final String runId;
        public final int total;
        private final int[] partition;
        private final long[] offset;

        OffsetLog(String runId, int total) {
            this.runId = runId;
            this.total = total;
            this.partition = new int[total + 1];
            this.offset = new long[total + 1];
            java.util.Arrays.fill(this.offset, -1);
        }

        void record(int seq, int p, long o) {
            partition[seq] = p;
            offset[seq] = o;
        }

        /** For orders with seq index >= fromIndex: per partition [minOffset, maxOffset]. */
        public Map<Integer, long[]> rangesFrom(int fromIndex) {
            Map<Integer, long[]> ranges = new HashMap<>();
            for (int seq = fromIndex + 1; seq <= total; seq++) {
                if (offset[seq] < 0) {
                    continue;
                }
                long[] r = ranges.computeIfAbsent(partition[seq], k -> new long[]{Long.MAX_VALUE, -1});
                r[0] = Math.min(r[0], offset[seq]);
                r[1] = Math.max(r[1], offset[seq]);
            }
            return ranges;
        }
    }
}
