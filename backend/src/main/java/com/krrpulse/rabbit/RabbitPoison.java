package com.krrpulse.rabbit;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.TimeUnit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import com.krrpulse.race.Broker;
import com.krrpulse.race.ProgressTicker;
import com.krrpulse.race.WorkerPools;
import com.krrpulse.scenario.PoisonAdapter;
import com.krrpulse.scenario.PoisonLedger;
import com.krrpulse.scenario.PoisonOrder;
import com.rabbitmq.client.AMQP;
import com.rabbitmq.client.BuiltinExchangeType;
import com.rabbitmq.client.Channel;
import com.rabbitmq.client.Connection;
import com.rabbitmq.client.DefaultConsumer;
import com.rabbitmq.client.Envelope;
import com.rabbitmq.client.GetResponse;

/**
 * RabbitMQ: the order queue is declared with a dead-letter exchange. A failed order is re-published
 * with an {@code x-retry-count} header after a backoff; after 3 retries it is rejected with
 * requeue=false and RabbitMQ itself routes it through the DLX into {@code krr.poison.dlq}.
 */
@Component
public class RabbitPoison implements PoisonAdapter {

    private static final Logger log = LoggerFactory.getLogger(RabbitPoison.class);

    static final String QUEUE = "krr.poison.orders";
    static final String DLX = "krr.poison.dlx";
    static final String DLQ = "krr.poison.dlq";
    static final String RETRY_HEADER = "x-retry-count";
    static final String REPLAY_HEADER = "x-replay-id";

    private final RabbitConnections connections;
    private final ProgressTicker ticker;
    private final ExecutorService workers = WorkerPools.fixed("rabbit-poison", 8);

    private volatile Connection connection;
    private volatile Channel channel; // publish/ack/get are serialized on it
    private volatile PoisonLedger ledger;

    public RabbitPoison(RabbitConnections connections, ProgressTicker ticker) {
        this.connections = connections;
        this.ticker = ticker;
    }

    @Override
    public Broker broker() {
        return Broker.RABBITMQ;
    }

    @Override
    public String mechanism() {
        return "nack(requeue=false) → DLX → " + DLQ;
    }

    @Override
    public synchronized void ensureReady() throws Exception {
        if (connection != null && connection.isOpen() && channel != null && channel.isOpen()) {
            return;
        }
        connection = connections.connect("krr-poison");
        Channel ch = connection.createChannel();
        ch.exchangeDeclare(DLX, BuiltinExchangeType.DIRECT, true);
        ch.queueDeclare(DLQ, true, false, false, null);
        ch.queueBind(DLQ, DLX, DLQ);
        Map<String, Object> args = new HashMap<>();
        args.put("x-dead-letter-exchange", DLX);
        args.put("x-dead-letter-routing-key", DLQ);
        ch.queueDeclare(QUEUE, true, false, false, args);
        ch.basicQos(32);
        ch.basicConsume(QUEUE, false, "krr-poison-consumer", new DefaultConsumer(ch) {
            @Override
            public void handleDelivery(String tag, Envelope env, AMQP.BasicProperties props, byte[] body) {
                workers.execute(() -> handle(env.getDeliveryTag(), props, body));
            }
        });
        channel = ch;
    }

    private void handle(long tag, AMQP.BasicProperties props, byte[] body) {
        PoisonLedger l = ledger;
        PoisonOrder order;
        try {
            order = PoisonOrder.decode(new String(body, StandardCharsets.UTF_8));
        } catch (Exception e) {
            reject(tag);
            return;
        }
        if (l == null) {
            ack(tag);
            return;
        }
        int retry = header(props, RETRY_HEADER);
        boolean replay = props != null && props.getHeaders() != null && props.getHeaders().containsKey(REPLAY_HEADER);
        switch (l.handle(order, retry, replay)) {
            case SUCCESS, STALE -> ack(tag);
            case RETRY -> {
                ticker.scheduler().schedule(() -> publish(QUEUE, order, retry + 1, null),
                        PoisonLedger.backoffMs(retry), TimeUnit.MILLISECONDS);
                ack(tag);
            }
            case QUARANTINE -> reject(tag); // broker dead-letters it via the DLX
        }
    }

    @Override
    public void start(PoisonLedger l, List<PoisonOrder> orders) throws Exception {
        purge();
        ledger = l;
        for (PoisonOrder o : orders) {
            publish(QUEUE, o, 0, null);
        }
    }

    @Override
    public List<PoisonOrder> drainDlq() throws Exception {
        List<GetResponse> got = new ArrayList<>();
        synchronized (channel) {
            GetResponse r;
            while ((r = channel.basicGet(DLQ, false)) != null) {
                got.add(r);
            }
        }
        List<PoisonOrder> orders = new ArrayList<>();
        for (GetResponse r : got) {
            orders.add(PoisonOrder.decode(new String(r.getBody(), StandardCharsets.UTF_8)));
        }
        synchronized (channel) {
            for (GetResponse r : got) {
                channel.basicAck(r.getEnvelope().getDeliveryTag(), false);
            }
        }
        return orders;
    }

    @Override
    public void republish(PoisonOrder order, String replayId) {
        publish(QUEUE, order, 0, replayId);
    }

    @Override
    public void returnToDlq(PoisonOrder order) {
        publish(DLQ, order, PoisonLedger.MAX_RETRY, null);
    }

    @Override
    public long dlqDepth() {
        try {
            synchronized (channel) {
                return channel.queueDeclarePassive(DLQ).getMessageCount();
            }
        } catch (Exception e) {
            return -1;
        }
    }

    @Override
    public void reset() {
        ledger = null;
        try {
            if (channel != null && channel.isOpen()) {
                purge();
            }
        } catch (Exception e) {
            log.warn("purge failed: {}", e.toString());
        }
    }

    private void purge() throws Exception {
        synchronized (channel) {
            channel.queuePurge(QUEUE);
            channel.queuePurge(DLQ);
        }
    }

    private void publish(String queue, PoisonOrder order, int retry, String replayId) {
        Map<String, Object> headers = new HashMap<>();
        headers.put(RETRY_HEADER, retry);
        if (replayId != null) {
            headers.put(REPLAY_HEADER, replayId);
        }
        AMQP.BasicProperties props = new AMQP.BasicProperties.Builder()
                .contentType("text/plain").deliveryMode(2).headers(headers).build();
        synchronized (channel) {
            try {
                channel.basicPublish("", queue, props, order.encode().getBytes(StandardCharsets.UTF_8));
            } catch (Exception e) {
                log.warn("publish to {} failed: {}", queue, e.toString());
            }
        }
    }

    private void ack(long tag) {
        synchronized (channel) {
            try {
                channel.basicAck(tag, false);
            } catch (Exception e) {
                log.debug("ack failed: {}", e.toString());
            }
        }
    }

    private void reject(long tag) {
        synchronized (channel) {
            try {
                channel.basicReject(tag, false);
            } catch (Exception e) {
                log.debug("reject failed: {}", e.toString());
            }
        }
    }

    private static int header(AMQP.BasicProperties props, String name) {
        if (props == null || props.getHeaders() == null) {
            return 0;
        }
        Object v = props.getHeaders().get(name);
        return v instanceof Number n ? n.intValue() : 0;
    }
}
