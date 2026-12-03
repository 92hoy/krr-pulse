package com.krrpulse.redis;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import io.lettuce.core.RedisClient;
import io.lettuce.core.api.StatefulRedisConnection;
import jakarta.annotation.PreDestroy;

/** One Lettuce client for the app; blocking reads get their own connections. */
@Component
public class RedisConnections {
    private final RedisClient client;

    public RedisConnections(@Value("${krr.redis.uri}") String uri) {
        this.client = RedisClient.create(uri);
    }

    public StatefulRedisConnection<String, String> connect() {
        return client.connect();
    }

    @PreDestroy
    public void close() {
        client.shutdown();
    }
}
