package com.krrpulse.redis;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;

import org.springframework.stereotype.Component;

import com.krrpulse.race.Broker;
import com.krrpulse.race.ConsumerDelay;
import com.krrpulse.race.OrderMessage;
import com.krrpulse.race.RaceSettings;
import com.krrpulse.race.WorkerPools;
import com.krrpulse.scenario.ReplayAdapter;
import com.krrpulse.scenario.ReplayStats;
import com.krrpulse.scenario.ReplayWork;

import io.lettuce.core.Limit;
import io.lettuce.core.Range;
import io.lettuce.core.StreamMessage;

/**
 * Redis Streams keep entries after XACK, but only within the stream's memory window: after the race
 * the stream is trimmed to the newest {@code krr.redis.race-retention} entries. Replay reads the range
 * of entry IDs the race wrote with XRANGE, so it gets back only what is still in memory.
 */
@Component
public class RedisReplay implements ReplayAdapter {

    private final RedisLane lane;
    private final ConsumerDelay delay;
    private final ExecutorService workers;

    public RedisReplay(RedisLane lane, ConsumerDelay delay, RaceSettings settings) {
        this.lane = lane;
        this.delay = delay;
        this.workers = WorkerPools.fixed("redis-replay", settings.consumerConcurrency);
    }

    @Override
    public Broker broker() {
        return Broker.REDIS_STREAMS;
    }

    @Override
    public String mechanism() {
        return "XRANGE (MAXLEN 메모리 윈도우 내 재조회)";
    }

    @Override
    public void replay(String sourceRunId, int fromOffset, int total, ReplayStats stats) throws Exception {
        RedisLane.IdLog log = lane.lastIdLog();
        if (log == null || !log.runId.equals(sourceRunId)) {
            stats.availableCount = 0;
            stats.note = "No stream IDs recorded for " + sourceRunId;
            return;
        }
        String min = null;
        String max = null;
        for (int seq = fromOffset + 1; seq < log.ids.length; seq++) {
            String id = log.ids[seq];
            if (id == null) {
                continue;
            }
            if (min == null || compare(id, min) < 0) {
                min = id;
            }
            if (max == null || compare(id, max) > 0) {
                max = id;
            }
        }
        List<StreamMessage<String, String>> found = new ArrayList<>();
        if (min != null) {
            String cursor = min;
            boolean first = true;
            while (true) {
                List<StreamMessage<String, String>> page = lane.admin().xrange(lane.stream(),
                        first ? Range.create(cursor, max) : Range.from(Range.Boundary.excluding(cursor), Range.Boundary.including(max)),
                        Limit.from(500));
                first = false;
                if (page.isEmpty()) {
                    break;
                }
                for (StreamMessage<String, String> m : page) {
                    OrderMessage msg = OrderMessage.decode(m.getBody().get("m"));
                    if (msg != null && sourceRunId.equals(msg.runId()) && msg.seq() - 1 >= fromOffset) {
                        found.add(m);
                    }
                }
                cursor = page.get(page.size() - 1).getId();
            }
        }
        stats.availableCount = found.size();
        ReplayWork.processAll(found.size(), workers, delay, stats);
        long length = lane.admin().xlen(lane.stream());
        stats.note = "Stream holds " + length + " entries (retention window " + lane.retention() + "); "
                + (total - found.size()) + " of the requested orders were already trimmed from memory.";
    }

    /** Compares stream IDs of the form ms-seq. */
    static int compare(String a, String b) {
        String[] x = a.split("-");
        String[] y = b.split("-");
        int c = Long.compare(Long.parseLong(x[0]), Long.parseLong(y[0]));
        return c != 0 ? c : Long.compare(Long.parseLong(x[1]), Long.parseLong(y[1]));
    }
}
