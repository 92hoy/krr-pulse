package com.krrpulse.race;

/** One broker's race pipeline: producer side plus a dedicated consumer. */
public interface BrokerLane {
    Broker broker();

    /** Connects and declares topology if needed. Safe to call repeatedly. */
    void ensureReady() throws Exception;

    boolean isReady();

    /** Drops any backlog left by an earlier run, so a new race starts from an empty lane. */
    void purge() throws Exception;

    /** Publishes one order; must update {@code lane.published} once the broker accepted it. */
    void publish(RaceRun run, LaneMetrics lane, OrderMessage msg);
}
