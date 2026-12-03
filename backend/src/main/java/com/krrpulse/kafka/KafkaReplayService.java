package com.krrpulse.kafka;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.ConsumerRecords;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.common.TopicPartition;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import com.krrpulse.race.ConsumerDelay;
import com.krrpulse.race.Ids;
import com.krrpulse.race.OrderMessage;
import com.krrpulse.race.ProgressTicker;
import com.krrpulse.race.RaceSettings;
import com.krrpulse.race.WorkerPools;
import com.krrpulse.sse.SseHub;

/**
 * Offset replay: a second, independent consumer (no consumer group, so the race group's committed
 * offsets are untouched) seeks each partition back to where order #fromOffset+1 of the last race was
 * written and re-reads the log up to the end of that race.
 */
@Service
public class KafkaReplayService {

    private static final Logger log = LoggerFactory.getLogger(KafkaReplayService.class);

    private final KafkaLane lane;
    private final ConsumerDelay delay;
    private final ProgressTicker ticker;
    private final SseHub hub;
    private final ExecutorService workers;
    private final AtomicBoolean busy = new AtomicBoolean();

    public KafkaReplayService(KafkaLane lane, ConsumerDelay delay, ProgressTicker ticker, SseHub hub, RaceSettings settings) {
        this.lane = lane;
        this.delay = delay;
        this.ticker = ticker;
        this.hub = hub;
        this.workers = WorkerPools.fixed("kafka-replay", settings.consumerConcurrency);
    }

    public String replay(int fromOffset) {
        KafkaLane.OffsetLog offsets = lane.lastOffsetLog();
        if (offsets == null) {
            throw new IllegalStateException("Run a race first: there is no Kafka log to replay yet");
        }
        if (fromOffset < 0 || fromOffset >= offsets.total) {
            throw new IllegalArgumentException("fromOffset must be between 0 and " + (offsets.total - 1));
        }
        if (!busy.compareAndSet(false, true)) {
            throw new IllegalStateException("A Kafka replay is already running");
        }
        String runId = Ids.newRunId();
        WorkerPools.daemon("kafka-replay-" + runId, () -> {
            try {
                run(runId, offsets, fromOffset);
            } catch (Exception e) {
                log.error("Kafka replay failed", e);
            } finally {
                busy.set(false);
            }
        }).start();
        return runId;
    }

    private void run(String runId, KafkaLane.OffsetLog offsets, int fromOffset) throws Exception {
        int totalCount = offsets.total - fromOffset;
        Map<Integer, long[]> ranges = offsets.rangesFrom(fromOffset);
        AtomicInteger processed = new AtomicInteger();
        long start = System.nanoTime();

        ScheduledFuture<?> progress = ticker.every(() -> hub.publish("KAFKA_REPLAY_PROGRESS", runId,
                (System.nanoTime() - start) / 1_000_000, progressPayload(fromOffset, processed.get(), totalCount, ranges)));

        Properties cp = KafkaLane.consumerProps(lane.bootstrap());
        cp.put("client.id", "krr-replay-" + runId);
        try (KafkaConsumer<String, String> consumer = new KafkaConsumer<>(cp)) {
            List<TopicPartition> tps = new ArrayList<>();
            ranges.keySet().forEach(p -> tps.add(new TopicPartition(lane.topic(), p)));
            consumer.assign(tps);
            for (TopicPartition tp : tps) {
                consumer.seek(tp, ranges.get(tp.partition())[0]); // rewind
            }
            List<TopicPartition> open = new ArrayList<>(tps);
            long deadline = System.nanoTime() + Duration.ofMinutes(5).toNanos();
            while (!open.isEmpty() && System.nanoTime() < deadline) {
                ConsumerRecords<String, String> records = consumer.poll(Duration.ofMillis(50));
                List<ConsumerRecord<String, String>> batch = new ArrayList<>();
                for (ConsumerRecord<String, String> rec : records) {
                    long end = ranges.get(rec.partition())[1];
                    if (rec.offset() > end) {
                        continue;
                    }
                    OrderMessage msg = OrderMessage.decode(rec.value());
                    if (msg != null && offsets.runId.equals(msg.runId()) && msg.seq() - 1 >= fromOffset) {
                        batch.add(rec);
                    }
                }
                CountDownLatch done = new CountDownLatch(batch.size());
                for (ConsumerRecord<String, String> rec : batch) {
                    workers.execute(() -> {
                        try {
                            delay.apply();
                            processed.incrementAndGet();
                        } finally {
                            done.countDown();
                        }
                    });
                }
                done.await();
                open.removeIf(tp -> consumer.position(tp) > ranges.get(tp.partition())[1]);
            }
        } finally {
            progress.cancel(false);
        }
        long elapsedMs = (System.nanoTime() - start) / 1_000_000;
        hub.publish("KAFKA_REPLAY_PROGRESS", runId, elapsedMs, progressPayload(fromOffset, processed.get(), totalCount, ranges));
        double durationSec = elapsedMs / 1000.0;
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("fromOffset", fromOffset);
        p.put("totalCount", totalCount);
        p.put("processedCount", processed.get());
        p.put("durationSec", Math.round(durationSec * 100) / 100.0);
        p.put("avgTps", durationSec <= 0 ? 0 : Math.round(processed.get() / durationSec));
        p.put("sourceRunId", offsets.runId);
        p.put("partitions", partitionInfo(ranges));
        p.put("feedMessage", String.format("[Kafka] 오프셋 #%,d부터 %,d건 재처리 완료 (%.2fs, 레이스 컨슈머 그룹 오프셋 보존)",
                fromOffset, processed.get(), durationSec));
        hub.publish("KAFKA_REPLAY_COMPLETED", runId, elapsedMs, p);
    }

    private static Map<String, Object> progressPayload(int fromOffset, int processed, int total, Map<Integer, long[]> ranges) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("fromOffset", fromOffset);
        p.put("currentOffset", fromOffset + processed); // logical cursor over the run's 0-based order index
        p.put("processedCount", processed);
        p.put("totalCount", total);
        p.put("progressPercent", Math.round(processed * 1000.0 / total) / 10.0);
        p.put("partitions", partitionInfo(ranges));
        return p;
    }

    private static List<Map<String, Object>> partitionInfo(Map<Integer, long[]> ranges) {
        List<Map<String, Object>> list = new ArrayList<>();
        ranges.forEach((partition, r) -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("partition", partition);
            m.put("startOffset", r[0]);
            m.put("endOffset", r[1]);
            list.add(m);
        });
        return list;
    }
}
