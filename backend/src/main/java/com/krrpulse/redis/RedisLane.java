package com.krrpulse.redis;

import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.atomic.AtomicBoolean;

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

import io.lettuce.core.Consumer;
import io.lettuce.core.RedisBusyException;
import io.lettuce.core.StreamMessage;
import io.lettuce.core.XAddArgs;
import io.lettuce.core.XGroupCreateArgs;
import io.lettuce.core.XReadArgs;
import io.lettuce.core.api.StatefulRedisConnection;
import io.lettuce.core.api.async.RedisAsyncCommands;
import io.lettuce.core.api.sync.RedisCommands;
import jakarta.annotation.PreDestroy;

/**
 * Redis Streams lane: async XADD from the publisher pool, and a consumer-group reader
 * (XREADGROUP BLOCK) that processes each batch on a worker pool and XACKs it.
 */
@Component
public class RedisLane implements BrokerLane {

    private static final Logger log = LoggerFactory.getLogger(RedisLane.class);
    static final String GROUP = "krr-race";

    private final RedisConnections connections;
    private final String stream;
    private final RaceTracker tracker;
    private final ConsumerDelay delay;
    private final ExecutorService workers;
    private final AtomicBoolean running = new AtomicBoolean();

    private volatile RedisAsyncCommands<String, String> publisher;
    private volatile RedisCommands<String, String> admin;
    private volatile StatefulRedisConnection<String, String> readerConn;

    public RedisLane(RedisConnections connections,
                     @Value("${krr.redis.race-stream}") String stream,
                     RaceTracker tracker, ConsumerDelay delay, RaceSettings settings) {
        this.connections = connections;
        this.stream = stream;
        this.tracker = tracker;
        this.delay = delay;
        this.workers = WorkerPools.fixed("redis-consume", settings.consumerConcurrency);
    }

    @Override
    public Broker broker() {
        return Broker.REDIS_STREAMS;
    }

    @Override
    public boolean isReady() {
        return publisher != null && running.get();
    }

    @Override
    public synchronized void ensureReady() {
        if (isReady()) {
            return;
        }
        admin = connections.connect().sync();
        admin.ping();
        try {
            admin.xgroupCreate(XReadArgs.StreamOffset.from(stream, "$"), GROUP, XGroupCreateArgs.Builder.mkstream());
        } catch (RedisBusyException e) {
            // BUSYGROUP: the consumer group already exists
        }
        publisher = connections.connect().async();
        readerConn = connections.connect();
        running.set(true);
        WorkerPools.daemon("redis-race-consumer", this::readLoop).start();
    }

    private void readLoop() {
        RedisCommands<String, String> reader = readerConn.sync();
        Consumer<String> me = Consumer.from(GROUP, "race-consumer-1");
        XReadArgs args = XReadArgs.Builder.block(100).count(500);
        while (running.get()) {
            try {
                List<StreamMessage<String, String>> batch =
                        reader.xreadgroup(me, args, XReadArgs.StreamOffset.lastConsumed(stream));
                if (batch == null || batch.isEmpty()) {
                    continue;
                }
                CountDownLatch done = new CountDownLatch(batch.size());
                for (StreamMessage<String, String> m : batch) {
                    workers.execute(() -> {
                        try {
                            OrderMessage msg = OrderMessage.decode(m.getBody().get("m"));
                            if (tracker.isCurrent(msg)) {
                                delay.apply();
                                tracker.onProcessed(Broker.REDIS_STREAMS, msg);
                            }
                        } finally {
                            done.countDown();
                        }
                    });
                }
                done.await();
                reader.xack(stream, GROUP, batch.stream().map(StreamMessage::getId).toArray(String[]::new));
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            } catch (Exception e) {
                if (running.get()) {
                    log.warn("Redis race reader error: {}", e.toString());
                    sleepQuietly(500);
                }
            }
        }
    }

    @Override
    public void purge() {
        // Drop old entries and move the group cursor to the end, so nothing stale is delivered.
        admin.xtrim(stream, 0);
        admin.xgroupSetid(XReadArgs.StreamOffset.latest(stream), GROUP);
    }

    @Override
    public void publish(RaceRun run, LaneMetrics lane, OrderMessage msg) {
        publisher.xadd(stream, XAddArgs.Builder.maxlen(100_000).approximateTrimming(), "m", msg.encode())
                .whenComplete((id, ex) -> {
                    if (ex != null) {
                        lane.publishFailed.incrementAndGet();
                    } else {
                        lane.published.incrementAndGet();
                    }
                });
    }

    private static void sleepQuietly(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    @PreDestroy
    public void close() {
        running.set(false);
        workers.shutdownNow();
    }
}
