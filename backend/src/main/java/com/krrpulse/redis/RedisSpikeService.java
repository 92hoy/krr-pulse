package com.krrpulse.redis;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.krrpulse.race.Ids;
import com.krrpulse.race.ProgressTicker;
import com.krrpulse.race.WorkerPools;
import com.krrpulse.sse.SseHub;

import io.lettuce.core.Limit;
import io.lettuce.core.Range;
import io.lettuce.core.RedisFuture;
import io.lettuce.core.StreamMessage;
import io.lettuce.core.XAddArgs;
import io.lettuce.core.XReadArgs;
import io.lettuce.core.api.StatefulRedisConnection;
import io.lettuce.core.api.async.RedisAsyncCommands;
import io.lettuce.core.api.sync.RedisCommands;

/**
 * Spike burst: pipelines N XADDs (exact MAXLEN window) into a dedicated stream while a reader on its
 * own connection tails it with XREAD BLOCK and measures publish-to-read latency per entry.
 */
@Service
public class RedisSpikeService {

    private static final Logger log = LoggerFactory.getLogger(RedisSpikeService.class);

    private final RedisConnections connections;
    private final ProgressTicker ticker;
    private final SseHub hub;
    private final String stream;
    private final int maxLen;
    private final AtomicBoolean busy = new AtomicBoolean();

    public RedisSpikeService(RedisConnections connections, ProgressTicker ticker, SseHub hub,
                             @Value("${krr.redis.spike-stream}") String stream,
                             @Value("${krr.redis.spike-max-len}") int maxLen) {
        this.connections = connections;
        this.ticker = ticker;
        this.hub = hub;
        this.stream = stream;
        this.maxLen = maxLen;
    }

    public String spike(int count) {
        if (count < 1 || count > 100_000) {
            throw new IllegalArgumentException("count must be between 1 and 100000");
        }
        if (!busy.compareAndSet(false, true)) {
            throw new IllegalStateException("A Redis spike is already running");
        }
        String runId = Ids.newRunId();
        WorkerPools.daemon("redis-spike-" + runId, () -> {
            try {
                run(runId, count);
            } catch (Exception e) {
                log.error("Redis spike failed", e);
            } finally {
                busy.set(false);
            }
        }).start();
        return runId;
    }

    private void run(String runId, int count) throws Exception {
        try (StatefulRedisConnection<String, String> pubConn = connections.connect();
             StatefulRedisConnection<String, String> readConn = connections.connect();
             StatefulRedisConnection<String, String> infoConn = connections.connect()) {
            RedisCommands<String, String> info = infoConn.sync();
            long lengthBefore = info.xlen(stream);
            List<StreamMessage<String, String>> last = info.xrevrange(stream, Range.create("-", "+"), Limit.from(1));
            String startId = last.isEmpty() ? "0-0" : last.get(0).getId();

            double[] latencies = new double[count];
            AtomicInteger read = new AtomicInteger();
            AtomicInteger published = new AtomicInteger();
            AtomicLong streamLength = new AtomicLong(lengthBefore);
            AtomicBoolean publishDone = new AtomicBoolean();
            long start = System.nanoTime();

            Thread reader = WorkerPools.daemon("redis-spike-reader", () -> {
                RedisCommands<String, String> r = readConn.sync();
                String cursor = startId;
                long idleSince = 0;
                while (read.get() < count) {
                    List<StreamMessage<String, String>> msgs =
                            r.xread(XReadArgs.Builder.block(100).count(1000), XReadArgs.StreamOffset.from(stream, cursor));
                    long now = System.nanoTime();
                    if (msgs == null || msgs.isEmpty()) {
                        // Entries trimmed by MAXLEN before we read them never arrive: stop once idle.
                        if (publishDone.get()) {
                            if (idleSince == 0) {
                                idleSince = now;
                            } else if (now - idleSince > 300_000_000L) {
                                break;
                            }
                        }
                        continue;
                    }
                    idleSince = 0;
                    for (StreamMessage<String, String> m : msgs) {
                        cursor = m.getId();
                        String ts = m.getBody().get("ts");
                        String rid = m.getBody().get("run");
                        if (ts != null && runId.equals(rid)) {
                            int i = read.getAndIncrement();
                            if (i < count) {
                                latencies[i] = (now - Long.parseLong(ts)) / 1_000_000.0;
                            }
                        }
                    }
                }
            });
            reader.start();

            ScheduledFuture<?> progress = ticker.every(() -> {
                try {
                    streamLength.set(info.xlen(stream));
                } catch (Exception ignored) {
                }
                hub.publish("REDIS_SPIKE_PROGRESS", runId, (System.nanoTime() - start) / 1_000_000,
                        payload(count, read.get(), published.get(), lengthBefore, streamLength.get(), latencies, null));
            });

            // Burst: pipeline every XADD and flush in chunks.
            RedisAsyncCommands<String, String> pub = pubConn.async();
            pubConn.setAutoFlushCommands(false);
            XAddArgs trim = XAddArgs.Builder.maxlen(maxLen); // exact trimming: the window is exactly maxLen
            List<RedisFuture<String>> pending = new ArrayList<>(500);
            for (int i = 0; i < count; i++) {
                pending.add(pub.xadd(stream, trim, "run", runId, "seq", Integer.toString(i), "ts", Long.toString(System.nanoTime())));
                if (pending.size() == 500 || i == count - 1) {
                    pubConn.flushCommands();
                    for (RedisFuture<String> f : pending) {
                        f.get(5, TimeUnit.SECONDS);
                    }
                    published.addAndGet(pending.size());
                    pending.clear();
                }
            }
            pubConn.setAutoFlushCommands(true);
            publishDone.set(true);
            reader.join(15_000);
            progress.cancel(false);
            long lengthAfter = info.xlen(stream);
            streamLength.set(lengthAfter);
            long elapsedMs = (System.nanoTime() - start) / 1_000_000;
            Map<String, Object> done = payload(count, read.get(), published.get(), lengthBefore, lengthAfter, latencies, elapsedMs);
            hub.publish("REDIS_SPIKE_PROGRESS", runId, elapsedMs,
                    payload(count, read.get(), published.get(), lengthBefore, lengthAfter, latencies, null));
            hub.publish("REDIS_SPIKE_COMPLETED", runId, elapsedMs, done);
        }
    }

    private Map<String, Object> payload(int count, int readCount, int published, long lengthBefore, long length,
                                        double[] latencies, Long durationMs) {
        int n = Math.min(readCount, count);
        double[] sorted = Arrays.copyOf(latencies, n);
        Arrays.sort(sorted);
        double avg = n == 0 ? 0 : Arrays.stream(sorted).sum() / n;
        double p99 = n == 0 ? 0 : sorted[Math.max(0, (int) Math.ceil(0.99 * n) - 1)];
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("broker", "REDIS_STREAMS");
        p.put("count", count);
        p.put("publishedCount", published);
        p.put("processedCount", n);
        p.put("streamLength", length);
        p.put("maxLen", maxLen);
        p.put("trimmedCount", Math.max(0, lengthBefore + published - length));
        p.put("avgLatencyMs", Math.round(avg * 100) / 100.0);
        p.put("p99LatencyMs", Math.round(p99 * 100) / 100.0);
        if (durationMs != null) {
            p.put("durationMs", durationMs);
            p.put("feedMessage", String.format("[Redis Streams] 스파이크 %,d건 · 평균 %.2fms / p99 %.2fms · MAXLEN %,d 유지 (트림 %,d건)",
                    count, avg, p99, maxLen, Math.max(0, lengthBefore + published - length)));
        }
        return p;
    }
}
