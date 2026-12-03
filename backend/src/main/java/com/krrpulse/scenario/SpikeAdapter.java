package com.krrpulse.scenario;

import com.krrpulse.race.Broker;

/** Bursts N messages into a dedicated destination while a consumer measures publish-to-read latency. */
public interface SpikeAdapter {
    Broker broker();

    /** Message cap of the destination, or null when the broker keeps everything (Kafka log). */
    Integer maxLen();

    void spike(String runId, int count, SpikeStats stats) throws Exception;
}
