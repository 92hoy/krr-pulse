package com.krrpulse.race;

import org.springframework.stereotype.Component;

/** Holds the current race run; consumers report processed orders here. */
@Component
public class RaceTracker {
    private volatile RaceRun current;

    public RaceRun current() {
        return current;
    }

    public void setCurrent(RaceRun run) {
        this.current = run;
    }

    public boolean isCurrent(OrderMessage msg) {
        RaceRun run = current;
        return run != null && msg != null && run.runId.equals(msg.runId());
    }

    /** Called by consumer workers after the (optionally delayed) processing of one order. */
    public void onProcessed(Broker broker, OrderMessage msg) {
        RaceRun run = current;
        if (run == null || msg == null || !run.runId.equals(msg.runId())) {
            return; // stale message from an earlier run
        }
        LaneMetrics lane = run.lanes.get(broker);
        if (lane.recordProcessed(msg.seq(), msg.publishNanos(), System.nanoTime())) {
            lane.rank = run.finishOrder.incrementAndGet();
        }
    }
}
