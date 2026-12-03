package com.krrpulse.rabbit;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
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
import com.rabbitmq.client.AMQP;
import com.rabbitmq.client.Channel;
import com.rabbitmq.client.Connection;
import com.rabbitmq.client.DefaultConsumer;
import com.rabbitmq.client.Envelope;

import jakarta.annotation.PreDestroy;

/**
 * RabbitMQ lane: publishes to queue {@code krr.race.orders} through the default exchange (one channel
 * per publisher thread, no publisher confirms) and consumes with manual ACKs and prefetch 250; each
 * delivery is processed on a worker pool and ACKed individually.
 */
@Component
public class RabbitLane implements BrokerLane {

    private static final Logger log = LoggerFactory.getLogger(RabbitLane.class);
    static final String QUEUE = "krr.race.orders";

    private final RabbitConnections connections;
    private final RaceTracker tracker;
    private final ConsumerDelay delay;
    private final ExecutorService workers;

    private volatile Connection connection;
    private volatile Channel adminChannel;
    private volatile Channel consumerChannel;
    private final ThreadLocal<Channel> publishChannel = new ThreadLocal<>();

    public RabbitLane(RabbitConnections connections, RaceTracker tracker, ConsumerDelay delay, RaceSettings settings) {
        this.connections = connections;
        this.tracker = tracker;
        this.delay = delay;
        this.workers = WorkerPools.fixed("rabbit-consume", settings.consumerConcurrency);
    }

    @Override
    public Broker broker() {
        return Broker.RABBITMQ;
    }

    @Override
    public boolean isReady() {
        return connection != null && connection.isOpen() && consumerChannel != null && consumerChannel.isOpen();
    }

    @Override
    public synchronized void ensureReady() throws Exception {
        if (isReady()) {
            return;
        }
        connection = connections.connect("krr-race");
        adminChannel = connection.createChannel();
        adminChannel.queueDeclare(QUEUE, false, false, false, null);

        Channel ch = connection.createChannel();
        ch.basicQos(250);
        ch.basicConsume(QUEUE, false, "krr-race-consumer", new DefaultConsumer(ch) {
            @Override
            public void handleDelivery(String tag, Envelope env, AMQP.BasicProperties props, byte[] body) {
                long deliveryTag = env.getDeliveryTag();
                workers.execute(() -> {
                    try {
                        OrderMessage msg = OrderMessage.decode(new String(body, StandardCharsets.UTF_8));
                        if (tracker.isCurrent(msg)) {
                            delay.apply();
                            tracker.onProcessed(Broker.RABBITMQ, msg);
                        }
                    } finally {
                        ack(ch, deliveryTag);
                    }
                });
            }
        });
        consumerChannel = ch;
    }

    private static void ack(Channel ch, long tag) {
        synchronized (ch) {
            try {
                ch.basicAck(tag, false);
            } catch (Exception e) {
                log.debug("ack failed: {}", e.toString());
            }
        }
    }

    @Override
    public void purge() throws Exception {
        adminChannel.queuePurge(QUEUE);
    }

    @Override
    public void publish(RaceRun run, LaneMetrics lane, OrderMessage msg) {
        try {
            Channel ch = publishChannel.get();
            if (ch == null || !ch.isOpen()) {
                ch = connection.createChannel();
                publishChannel.set(ch);
            }
            ch.basicPublish("", QUEUE, null, msg.encode().getBytes(StandardCharsets.UTF_8));
            lane.published.incrementAndGet();
        } catch (Exception e) {
            lane.publishFailed.incrementAndGet();
        }
    }

    /** Fetches one message without consuming it (it is requeued right away), or null when the queue is empty. */
    public com.rabbitmq.client.GetResponse peek() throws Exception {
        synchronized (adminChannel) {
            com.rabbitmq.client.GetResponse r = adminChannel.basicGet(QUEUE, false);
            if (r != null) {
                adminChannel.basicNack(r.getEnvelope().getDeliveryTag(), false, true);
            }
            return r;
        }
    }

    /** Ready-message count as reported by the broker (passive declare). */
    public long queueDepth() {
        try {
            return adminChannel.queueDeclarePassive(QUEUE).getMessageCount();
        } catch (Exception e) {
            return -1;
        }
    }

    @PreDestroy
    public void close() {
        workers.shutdownNow();
        try {
            if (connection != null) {
                connection.close(2000);
            }
        } catch (Exception ignored) {
        }
    }
}
