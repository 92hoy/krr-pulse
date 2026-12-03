package com.krrpulse.redis;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import com.krrpulse.race.Broker;
import com.krrpulse.race.WorkerPools;
import com.krrpulse.scenario.SpikeAdapter;
import com.krrpulse.scenario.SpikeStats;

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
 * Spike: pipelines N XADDs with exact MAXLEN into {@code krr:spike} while a reader on its own
 * connection tails the stream with XREAD BLOCK. Consumed entries stay in the stream up to MAXLEN.
 */
@Component
public class RedisSpike implements SpikeAdapter {

    private final RedisConnections connections;
    private final String stream;
    private final int maxLen;

    public RedisSpike(RedisConnections connections,
                      @Value("${krr.redis.spike-stream}") String stream,
                      @Value("${krr.redis.spike-max-len}") int maxLen) {
        this.connections = connections;
        this.stream = stream;
        this.maxLen = maxLen;
    }

    @Override
    public Broker broker() {
        return Broker.REDIS_STREAMS;
    }

    @Override
    public Integer maxLen() {
        return maxLen;
    }

    @Override
    public void spike(String runId, int count, SpikeStats stats) throws Exception {
        try (StatefulRedisConnection<String, String> pubConn = connections.connect();
             StatefulRedisConnection<String, String> readConn = connections.connect();
             StatefulRedisConnection<String, String> infoConn = connections.connect()) {
            RedisCommands<String, String> info = infoConn.sync();
            long lengthBefore = info.xlen(stream);
            List<StreamMessage<String, String>> last = info.xrevrange(stream, Range.create("-", "+"), Limit.from(1));
            String startId = last.isEmpty() ? "0-0" : last.get(0).getId();
            java.util.concurrent.atomic.AtomicBoolean publishDone = new java.util.concurrent.atomic.AtomicBoolean();

            Thread reader = WorkerPools.daemon("redis-spike-reader", () -> {
                RedisCommands<String, String> r = readConn.sync();
                String cursor = startId;
                long idleSince = 0;
                while (stats.consumed.get() < count) {
                    List<StreamMessage<String, String>> msgs =
                            r.xread(XReadArgs.Builder.block(100).count(1000), XReadArgs.StreamOffset.from(stream, cursor));
                    long now = System.nanoTime();
                    if (msgs == null || msgs.isEmpty()) {
                        // Entries trimmed by MAXLEN before the reader reached them never arrive.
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
                        if (ts != null && runId.equals(m.getBody().get("run"))) {
                            stats.recordConsumed(Long.parseLong(ts), now);
                        }
                    }
                }
            });
            reader.start();

            RedisAsyncCommands<String, String> pub = pubConn.async();
            pubConn.setAutoFlushCommands(false);
            XAddArgs trim = XAddArgs.Builder.maxlen(maxLen); // exact trimming
            List<RedisFuture<String>> pending = new ArrayList<>(500);
            for (int i = 0; i < count; i++) {
                pending.add(pub.xadd(stream, trim, "run", runId, "seq", Integer.toString(i), "ts", Long.toString(System.nanoTime())));
                if (pending.size() == 500 || i == count - 1) {
                    pubConn.flushCommands();
                    for (RedisFuture<String> f : pending) {
                        f.get(5, TimeUnit.SECONDS);
                    }
                    stats.published.addAndGet(pending.size());
                    stats.retained = info.xlen(stream);
                    pending.clear();
                }
            }
            pubConn.setAutoFlushCommands(true);
            publishDone.set(true);
            reader.join(15_000);
            long lengthAfter = info.xlen(stream);
            stats.retained = lengthAfter;
            stats.trimmed = Math.max(0, lengthBefore + stats.published.get() - lengthAfter);
            stats.note = "Read entries stay in the stream; XADD MAXLEN " + maxLen + " evicts the oldest beyond the window.";
        }
    }
}
