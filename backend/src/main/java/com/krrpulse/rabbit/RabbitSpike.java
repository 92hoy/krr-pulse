package com.krrpulse.rabbit;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import com.krrpulse.race.Broker;
import com.krrpulse.scenario.SpikeAdapter;
import com.krrpulse.scenario.SpikeStats;
import com.rabbitmq.client.AMQP;
import com.rabbitmq.client.Channel;
import com.rabbitmq.client.Connection;
import com.rabbitmq.client.DefaultConsumer;
import com.rabbitmq.client.Envelope;

/**
 * Spike into queue {@code krr.spike} declared with {@code x-max-length} (drop-head overflow), consumed
 * with auto-ack. A consumed message is gone, so what stays stored afterwards is only what is still queued.
 */
@Component
public class RabbitSpike implements SpikeAdapter {

    static final String QUEUE = "krr.spike";

    private final RabbitConnections connections;
    private final int maxLen;

    public RabbitSpike(RabbitConnections connections, @Value("${krr.redis.spike-max-len}") int maxLen) {
        this.connections = connections;
        this.maxLen = maxLen;
    }

    @Override
    public Broker broker() {
        return Broker.RABBITMQ;
    }

    @Override
    public Integer maxLen() {
        return maxLen;
    }

    @Override
    public void spike(String runId, int count, SpikeStats stats) throws Exception {
        try (Connection conn = connections.connect("krr-spike")) {
            Channel admin = conn.createChannel();
            Map<String, Object> args = new HashMap<>();
            args.put("x-max-length", maxLen);
            args.put("x-overflow", "drop-head");
            admin.queueDeclare(QUEUE, false, false, false, args);
            admin.queuePurge(QUEUE);

            CountDownLatch all = new CountDownLatch(1);
            Channel consumer = conn.createChannel();
            consumer.basicQos(1000);
            String tag = consumer.basicConsume(QUEUE, true, new DefaultConsumer(consumer) {
                @Override
                public void handleDelivery(String t, Envelope env, AMQP.BasicProperties props, byte[] body) {
                    long now = System.nanoTime();
                    String[] f = new String(body, StandardCharsets.UTF_8).split("\\|");
                    if (f.length == 3 && runId.equals(f[0])) {
                        stats.recordConsumed(Long.parseLong(f[2]), now);
                        if (stats.consumed.get() >= count) {
                            all.countDown();
                        }
                    }
                }
            });

            Channel pub = conn.createChannel();
            for (int i = 0; i < count; i++) {
                pub.basicPublish("", QUEUE, null, (runId + "|" + i + "|" + System.nanoTime()).getBytes(StandardCharsets.UTF_8));
                stats.published.incrementAndGet();
            }
            // Wait for the consumer to drain; anything dropped by x-max-length never arrives.
            long lastSeen = -1;
            long idleSince = System.nanoTime();
            while (!all.await(100, TimeUnit.MILLISECONDS)) {
                long c = stats.consumed.get();
                if (c != lastSeen) {
                    lastSeen = c;
                    idleSince = System.nanoTime();
                } else if (System.nanoTime() - idleSince > 500_000_000L) {
                    break;
                }
            }
            consumer.basicCancel(tag);
            long depth = admin.queueDeclarePassive(QUEUE).getMessageCount();
            stats.retained = depth;
            stats.trimmed = Math.max(0, stats.published.get() - stats.consumed.get() - depth);
            stats.note = "Auto-acked messages are deleted on delivery; x-max-length " + maxLen + " drops the oldest when the queue is full.";
        }
    }
}
