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
    private final int retention;
    private volatile String trimmedRunId;
    /** Stream entry ID of every order of the latest run, for replay. */
    private volatile IdLog idLog;

    public RedisLane(RedisConnections connections,
                     @Value("${krr.redis.race-stream}") String stream,
                     @Value("${krr.redis.race-retention}") int retention,
                     RaceTracker tracker, ConsumerDelay delay, RaceSettings settings) {
        this.connections = connections;
        this.stream = stream;
        this.retention = retention;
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
                applyRetention(reader);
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

    /**
     * Memory retention window: once the consumer group has processed the whole run, keep only the
     * newest {@code retention} entries (XTRIM MAXLEN). Trimming only after the group caught up means
     * no unread order is ever dropped during the race.
     */
    private void applyRetention(RedisCommands<String, String> cmd) {
        RaceRun run = tracker.current();
        if (run == null || run.runId.equals(trimmedRunId)) {
            return;
        }
        LaneMetrics lane = run.lanes.get(Broker.REDIS_STREAMS);
        if (lane.finished()) {
            trimmedRunId = run.runId;
            Long trimmed = cmd.xtrim(stream, retention);
            log.info("Redis retention: kept the newest {} entries of {} ({} trimmed)", retention, stream, trimmed);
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
        IdLog ids = idLogFor(run);
        publisher.xadd(stream, XAddArgs.Builder.maxlen(100_000).approximateTrimming(), "m", msg.encode())
                .whenComplete((id, ex) -> {
                    if (ex != null) {
                        lane.publishFailed.incrementAndGet();
                    } else {
                        ids.ids[msg.seq()] = id;
                        lane.published.incrementAndGet();
                    }
                });
    }

    private IdLog idLogFor(RaceRun run) {
        IdLog current = idLog;
        if (current == null || !current.runId.equals(run.runId)) {
            synchronized (this) {
                current = idLog;
                if (current == null || !current.runId.equals(run.runId)) {
                    current = new IdLog(run.runId, run.total);
                    idLog = current;
                }
            }
        }
        return current;
    }

    public IdLog lastIdLog() {
        return idLog;
    }

    public String stream() {
        return stream;
    }

    public RedisCommands<String, String> admin() {
        return admin;
    }

    public int retention() {
        return retention;
    }

    public static final class IdLog {
        public final String runId;
        public final String[] ids; // by seq, 1-based

        IdLog(String runId, int total) {
            this.runId = runId;
            this.ids = new String[total + 1];
        }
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
