package com.krrpulse.rabbit;

import org.springframework.stereotype.Component;

import com.krrpulse.race.Broker;
import com.krrpulse.scenario.ReplayAdapter;
import com.krrpulse.scenario.ReplayStats;
import com.rabbitmq.client.GetResponse;

/**
 * RabbitMQ deletes a message from a classic queue once it is ACKed, so there is nothing to re-read.
 * This asks the broker anyway: it counts the race queue and tries to fetch from it.
 */
@Component
public class RabbitReplay implements ReplayAdapter {

    private final RabbitLane lane;

    public RabbitReplay(RabbitLane lane) {
        this.lane = lane;
    }

    @Override
    public Broker broker() {
        return Broker.RABBITMQ;
    }

    @Override
    public String mechanism() {
        return "ACK 시 큐에서 삭제 (재조회 불가)";
    }

    @Override
    public void replay(String sourceRunId, int fromOffset, int total, ReplayStats stats) throws Exception {
        lane.ensureReady();
        long depth = lane.queueDepth();
        GetResponse r = lane.peek();
        stats.availableCount = (int) Math.max(0, Math.min(depth, total));
        if (r == null) {
            stats.availableCount = 0;
        }
        stats.note = "Queue " + RabbitLane.QUEUE + " holds " + Math.max(0, depth)
                + " messages: ACKed orders were removed by the broker, so none of the " + total + " can be re-read.";
    }
}
