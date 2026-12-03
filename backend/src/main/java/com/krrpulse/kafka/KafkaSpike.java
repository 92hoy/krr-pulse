package com.krrpulse.kafka;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Properties;

import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.TopicPartition;
import org.springframework.stereotype.Component;

import com.krrpulse.race.Broker;
import com.krrpulse.scenario.SpikeAdapter;
import com.krrpulse.scenario.SpikeStats;

/**
 * Spike into topic {@code krr.spike}. Kafka keeps every record on disk until the topic's retention
 * (7 days by default) whether or not it was consumed, so nothing is trimmed and everything is retained.
 */
@Component
public class KafkaSpike implements SpikeAdapter {

    static final String TOPIC = "krr.spike";
    static final int PARTITIONS = 3;

    private final KafkaLane lane;

    public KafkaSpike(KafkaLane lane) {
        this.lane = lane;
    }

    @Override
    public Broker broker() {
        return Broker.KAFKA;
    }

    @Override
    public Integer maxLen() {
        return null;
    }

    @Override
    public void spike(String runId, int count, SpikeStats stats) throws Exception {
        lane.ensureReady();
        KafkaLane.ensureTopics(lane.bootstrap(), Map.of(TOPIC, PARTITIONS));
        Properties cp = KafkaLane.consumerProps(lane.bootstrap());
        cp.put("client.id", "krr-spike");
        try (KafkaConsumer<String, String> consumer = new KafkaConsumer<>(cp)) {
            List<TopicPartition> tps = new ArrayList<>();
            for (int p = 0; p < PARTITIONS; p++) {
                tps.add(new TopicPartition(TOPIC, p));
            }
            consumer.assign(tps);
            consumer.seekToEnd(tps);
            tps.forEach(consumer::position);
            Map<TopicPartition, Long> endBefore = consumer.endOffsets(tps);

            Thread producer = new Thread(() -> {
                for (int i = 0; i < count; i++) {
                    lane.producer().send(new ProducerRecord<>(TOPIC, Integer.toString(i), runId + "|" + i + "|" + System.nanoTime()),
                            (md, ex) -> {
                                if (ex == null) {
                                    stats.published.incrementAndGet();
                                }
                            });
                }
                lane.producer().flush();
            }, "kafka-spike-producer");
            producer.start();

            long idleSince = System.nanoTime();
            while (stats.consumed.get() < count) {
                var records = consumer.poll(Duration.ofMillis(50));
                long now = System.nanoTime();
                if (records.isEmpty()) {
                    if (!producer.isAlive() && now - idleSince > 1_000_000_000L) {
                        break;
                    }
                    continue;
                }
                idleSince = now;
                for (ConsumerRecord<String, String> r : records) {
                    String[] f = r.value().split("\\|");
                    if (f.length == 3 && runId.equals(f[0])) {
                        stats.recordConsumed(Long.parseLong(f[2]), now);
                    }
                }
            }
            producer.join(10_000);
            Map<TopicPartition, Long> endAfter = consumer.endOffsets(tps);
            long added = 0;
            for (TopicPartition tp : tps) {
                added += endAfter.get(tp) - endBefore.get(tp);
            }
            stats.retained = added; // all of this spike's records are still in the log
            stats.trimmed = 0;
            stats.note = "Consumed records stay in the log (retention.ms, default 7 days); offsets "
                    + endBefore.values().stream().mapToLong(Long::longValue).sum() + " → "
                    + endAfter.values().stream().mapToLong(Long::longValue).sum() + ".";
        }
    }
}
