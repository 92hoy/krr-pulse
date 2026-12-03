package com.krrpulse.race;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

@Component
public class RaceSettings {
    public final int totalCount;
    public final int publisherThreads;
    public final int publisherQueueCapacity;
    public final int consumerConcurrency;

    public RaceSettings(@Value("${krr.race.total-count}") int totalCount,
                        @Value("${krr.race.publisher-threads}") int publisherThreads,
                        @Value("${krr.race.publisher-queue-capacity}") int publisherQueueCapacity,
                        @Value("${krr.race.consumer-concurrency}") int consumerConcurrency) {
        this.totalCount = totalCount;
        this.publisherThreads = publisherThreads;
        this.publisherQueueCapacity = publisherQueueCapacity;
        this.consumerConcurrency = consumerConcurrency;
    }
}
