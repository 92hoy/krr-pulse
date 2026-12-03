package com.krrpulse.kafka;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.concurrent.ExecutorService;

import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.common.TopicPartition;
import org.springframework.stereotype.Component;

import com.krrpulse.race.Broker;
import com.krrpulse.race.ConsumerDelay;
import com.krrpulse.race.OrderMessage;
import com.krrpulse.race.RaceSettings;
import com.krrpulse.race.WorkerPools;
import com.krrpulse.scenario.ReplayAdapter;
import com.krrpulse.scenario.ReplayStats;
import com.krrpulse.scenario.ReplayWork;

/**
 * Kafka keeps the log after consumption. A second consumer with no consumer group (the race group's
 * committed offsets stay untouched) seeks each partition back to where order #fromOffset+1 of the
 * last race was written and re-reads up to the end of that race.
 */
@Component
public class KafkaReplay implements ReplayAdapter {

    private final KafkaLane lane;
    private final ConsumerDelay delay;
    private final ExecutorService workers;

    public KafkaReplay(KafkaLane lane, ConsumerDelay delay, RaceSettings settings) {
        this.lane = lane;
        this.delay = delay;
        this.workers = WorkerPools.fixed("kafka-replay", settings.consumerConcurrency);
    }

    @Override
    public Broker broker() {
        return Broker.KAFKA;
    }

    @Override
    public String mechanism() {
        return "consumer.seek(offset) 오프셋 역행";
    }

    @Override
    public void replay(String sourceRunId, int fromOffset, int total, ReplayStats stats) throws Exception {
        KafkaLane.OffsetLog offsets = lane.lastOffsetLog();
        if (offsets == null || !offsets.runId.equals(sourceRunId)) {
            stats.availableCount = 0;
            stats.note = "No Kafka offsets recorded for " + sourceRunId;
            return;
        }
        Map<Integer, long[]> ranges = offsets.rangesFrom(fromOffset);
        Properties cp = KafkaLane.consumerProps(lane.bootstrap());
        cp.put("client.id", "krr-replay");
        List<ConsumerRecord<String, String>> found = new ArrayList<>();
        try (KafkaConsumer<String, String> consumer = new KafkaConsumer<>(cp)) {
            List<TopicPartition> tps = new ArrayList<>();
            ranges.keySet().forEach(p -> tps.add(new TopicPartition(lane.topic(), p)));
            consumer.assign(tps);
            for (TopicPartition tp : tps) {
                consumer.seek(tp, ranges.get(tp.partition())[0]); // rewind
            }
            List<TopicPartition> open = new ArrayList<>(tps);
            long deadline = System.nanoTime() + Duration.ofSeconds(30).toNanos();
            while (!open.isEmpty() && System.nanoTime() < deadline) {
                for (ConsumerRecord<String, String> rec : consumer.poll(Duration.ofMillis(50))) {
                    if (rec.offset() > ranges.get(rec.partition())[1]) {
                        continue;
                    }
                    OrderMessage msg = OrderMessage.decode(rec.value());
                    if (msg != null && sourceRunId.equals(msg.runId()) && msg.seq() - 1 >= fromOffset) {
                        found.add(rec);
                    }
                }
                open.removeIf(tp -> consumer.position(tp) > ranges.get(tp.partition())[1]);
            }
        }
        stats.availableCount = found.size();
        ReplayWork.processAll(found.size(), workers, delay, stats);
        stats.note = "Re-read " + found.size() + " records from " + ranges.size()
                + " partitions; the race consumer group's committed offsets were not changed.";
    }
}
