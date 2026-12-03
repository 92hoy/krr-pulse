package com.krrpulse.redis;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.atomic.AtomicBoolean;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import com.krrpulse.race.Broker;
import com.krrpulse.race.WorkerPools;
import com.krrpulse.scenario.PoisonAdapter;
import com.krrpulse.scenario.PoisonLedger;
import com.krrpulse.scenario.PoisonOrder;

import io.lettuce.core.Consumer;
import io.lettuce.core.Limit;
import io.lettuce.core.models.stream.PendingMessage;
import io.lettuce.core.Range;
import io.lettuce.core.RedisBusyException;
import io.lettuce.core.StreamMessage;
import io.lettuce.core.XGroupCreateArgs;
import io.lettuce.core.XReadArgs;
import io.lettuce.core.api.StatefulRedisConnection;
import io.lettuce.core.api.sync.RedisCommands;
import jakarta.annotation.PreDestroy;

/**
 * Redis Streams: a failed order is simply not XACKed, so it stays in the consumer group's pending
 * entries list (PEL). The consumer scans the PEL with XPENDING; an entry idle longer than its backoff
 * is re-delivered with XCLAIM (which raises its delivery count). Once it has failed 1 + 3 deliveries
 * it is copied to the dead-letter stream {@code krr:poison:dlq} with XADD and removed from the PEL
 * with XACK.
 */
@Component
public class RedisPoison implements PoisonAdapter {

    private static final Logger log = LoggerFactory.getLogger(RedisPoison.class);

    static final String STREAM = "krr:poison:orders";
    static final String DLQ = "krr:poison:dlq";
    static final String GROUP = "krr-poison";

    private final RedisConnections connections;
    private final ExecutorService workers = WorkerPools.fixed("redis-poison", 8);
    private final AtomicBoolean running = new AtomicBoolean();
    private final Set<String> inFlight = ConcurrentHashMap.newKeySet();

    private volatile RedisCommands<String, String> cmd;
    private volatile StatefulRedisConnection<String, String> readerConn;
    private volatile PoisonLedger ledger;

    public RedisPoison(RedisConnections connections) {
        this.connections = connections;
    }

    @Override
    public Broker broker() {
        return Broker.REDIS_STREAMS;
    }

    @Override
    public String mechanism() {
        return "PEL → XPENDING/XCLAIM, 배달 4회 실패 시 XADD " + DLQ + " + XACK";
    }

    @Override
    public synchronized void ensureReady() {
        if (running.get()) {
            return;
        }
        cmd = connections.connect().sync();
        createGroup();
        readerConn = connections.connect();
        running.set(true);
        WorkerPools.daemon("redis-poison-consumer", this::loop).start();
    }

    private void createGroup() {
        try {
            cmd.xgroupCreate(XReadArgs.StreamOffset.from(STREAM, "$"), GROUP, XGroupCreateArgs.Builder.mkstream());
        } catch (RedisBusyException e) {
            // group exists
        }
    }

    private void loop() {
        RedisCommands<String, String> r = readerConn.sync();
        Consumer<String> me = Consumer.from(GROUP, "poison-consumer-1");
        while (running.get()) {
            try {
                // 1) new entries
                List<StreamMessage<String, String>> fresh =
                        r.xreadgroup(me, XReadArgs.Builder.block(20).count(100), XReadArgs.StreamOffset.lastConsumed(STREAM));
                if (fresh != null) {
                    for (StreamMessage<String, String> m : fresh) {
                        dispatch(m, 0);
                    }
                }
                // 2) failed entries waiting in the PEL
                List<PendingMessage> pending = r.xpending(STREAM, GROUP, Range.create("-", "+"), Limit.from(200));
                for (PendingMessage p : pending) {
                    if (inFlight.contains(p.getId())) {
                        continue;
                    }
                    int retriesSoFar = (int) p.getRedeliveryCount() - 1;
                    if (p.getMsSinceLastDelivery() < PoisonLedger.backoffMs(retriesSoFar)) {
                        continue;
                    }
                    List<StreamMessage<String, String>> claimed =
                            r.xclaim(STREAM, me, PoisonLedger.backoffMs(retriesSoFar), p.getId());
                    for (StreamMessage<String, String> m : claimed) {
                        dispatch(m, retriesSoFar + 1);
                    }
                }
            } catch (Exception e) {
                if (running.get()) {
                    log.warn("Redis poison consumer error: {}", e.toString());
                    if (e.getMessage() != null && e.getMessage().contains("NOGROUP")) {
                        createGroup();
                    }
                    sleep(200);
                }
            }
        }
    }

    private void dispatch(StreamMessage<String, String> m, int retry) {
        if (m.getBody() == null || m.getBody().get("o") == null) {
            cmd.xack(STREAM, GROUP, m.getId());
            return;
        }
        inFlight.add(m.getId());
        workers.execute(() -> {
            try {
                handle(m, retry);
            } finally {
                inFlight.remove(m.getId());
            }
        });
    }

    private void handle(StreamMessage<String, String> m, int retry) {
        PoisonLedger l = ledger;
        PoisonOrder order = PoisonOrder.decode(m.getBody().get("o"));
        if (l == null) {
            cmd.xack(STREAM, GROUP, m.getId());
            return;
        }
        boolean replay = m.getBody().containsKey("replay");
        switch (l.handle(order, retry, replay)) {
            case SUCCESS, STALE -> cmd.xack(STREAM, GROUP, m.getId());
            case RETRY -> { } // no XACK: stays in the PEL until XCLAIM picks it up again
            case QUARANTINE -> {
                cmd.xadd(DLQ, "o", order.encode(), "deliveries", Integer.toString(retry + 1));
                cmd.xack(STREAM, GROUP, m.getId());
            }
        }
    }

    @Override
    public void start(PoisonLedger l, List<PoisonOrder> orders) {
        // Fresh streams and group for each batch.
        ledger = null;
        cmd.del(STREAM, DLQ);
        createGroup();
        ledger = l;
        for (PoisonOrder o : orders) {
            cmd.xadd(STREAM, "o", o.encode());
        }
    }

    @Override
    public List<PoisonOrder> drainDlq() {
        List<PoisonOrder> orders = new ArrayList<>();
        List<StreamMessage<String, String>> all = cmd.xrange(DLQ, Range.create("-", "+"));
        for (StreamMessage<String, String> m : all) {
            orders.add(PoisonOrder.decode(m.getBody().get("o")));
        }
        if (!all.isEmpty()) {
            cmd.xdel(DLQ, all.stream().map(StreamMessage::getId).toArray(String[]::new));
        }
        return orders;
    }

    @Override
    public void republish(PoisonOrder order, String replayId) {
        cmd.xadd(STREAM, "o", order.encode(), "replay", replayId);
    }

    @Override
    public void returnToDlq(PoisonOrder order) {
        cmd.xadd(DLQ, "o", order.encode(), "deliveries", Integer.toString(PoisonLedger.MAX_RETRY + 1));
    }

    @Override
    public long dlqDepth() {
        try {
            return cmd.xlen(DLQ);
        } catch (Exception e) {
            return -1;
        }
    }

    @Override
    public void reset() {
        ledger = null;
        if (cmd != null) {
            cmd.del(STREAM, DLQ);
            createGroup();
        }
    }

    private static void sleep(long ms) {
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
