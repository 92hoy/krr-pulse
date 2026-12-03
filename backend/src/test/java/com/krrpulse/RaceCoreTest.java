package com.krrpulse;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

import com.krrpulse.race.Broker;
import com.krrpulse.race.LaneMetrics;
import com.krrpulse.race.OrderMessage;

class RaceCoreTest {

    @Test
    void orderMessageRoundTrips() {
        OrderMessage m = new OrderMessage("run_20261203_160100_a1b2", 42, 123456789L);
        assertThat(OrderMessage.decode(m.encode())).isEqualTo(m);
        assertThat(m.orderId()).isEqualTo("ORD-0042");
        assertThat(OrderMessage.decode("garbage")).isNull();
    }

    @Test
    void laneCountsEachOrderOnceAndDetectsFinish() {
        LaneMetrics lane = new LaneMetrics(Broker.KAFKA, 3);
        long t0 = 0;
        assertThat(lane.recordProcessed(1, t0, 1_000_000)).isFalse();
        assertThat(lane.recordProcessed(1, t0, 2_000_000)).isFalse(); // redelivery ignored
        assertThat(lane.recordProcessed(2, t0, 3_000_000)).isFalse();
        assertThat(lane.recordProcessed(3, t0, 4_000_000)).isTrue();
        assertThat(lane.processed.get()).isEqualTo(3);
        assertThat(lane.finished()).isTrue();
        assertThat(lane.percentileLatencyMs(50)).isEqualTo(3.0);
        assertThat(lane.percentileLatencyMs(95)).isEqualTo(4.0);
    }
}
