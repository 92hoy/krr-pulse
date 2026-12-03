package com.krrpulse.scenario;

import com.krrpulse.race.Broker;

/** Re-reads orders of the last race that were already consumed. */
public interface ReplayAdapter {
    Broker broker();

    /** Mechanism shown in the UI, e.g. "offset seek". */
    String mechanism();

    /**
     * Counts how many of the requested orders the broker still stores, then re-reads them, applying
     * the consumer delay per order and updating {@code stats}.
     */
    void replay(String sourceRunId, int fromOffset, int total, ReplayStats stats) throws Exception;
}
