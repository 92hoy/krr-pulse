package com.krrpulse;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

import com.krrpulse.race.Broker;
import com.krrpulse.scenario.PoisonLedger;
import com.krrpulse.scenario.PoisonLedger.Outcome;
import com.krrpulse.scenario.PoisonOrder;

class PoisonLedgerTest {

    @Test
    void retriesThreeTimesThenQuarantines() {
        PoisonLedger l = new PoisonLedger(Broker.KAFKA, "run_x", "b1", 2);
        PoisonOrder bad = new PoisonOrder("b1", "ORD-1001", "p", -2, -30000, false);
        assertThat(l.handle(bad, 0, false)).isEqualTo(Outcome.RETRY);
        assertThat(l.handle(bad, 1, false)).isEqualTo(Outcome.RETRY);
        assertThat(l.handle(bad, 2, false)).isEqualTo(Outcome.RETRY);
        assertThat(l.handle(bad, 3, false)).isEqualTo(Outcome.QUARANTINE);
        assertThat(l.items()).hasSize(1);
        assertThat(l.items().get(0)).containsEntry("reasonCode", "NEGATIVE_QUANTITY").containsEntry("retryCount", 3);
    }

    @Test
    void goodOrderSucceedsAndOtherBatchesAreStale() {
        PoisonLedger l = new PoisonLedger(Broker.REDIS_STREAMS, "run_x", "b1", 1);
        assertThat(l.handle(new PoisonOrder("b1", "ORD-1002", "p", 2, 30000, false), 0, false)).isEqualTo(Outcome.SUCCESS);
        assertThat(l.handle(new PoisonOrder("b0", "ORD-1003", "p", 2, 30000, false), 0, false)).isEqualTo(Outcome.STALE);
        assertThat(l.summary()).containsEntry("successCount", 1);
    }

    @Test
    void pgTimeoutIsDetected() {
        PoisonLedger l = new PoisonLedger(Broker.RABBITMQ, "run_x", "b1", 1);
        assertThat(l.handle(new PoisonOrder("b1", "ORD-1004", "p", 1, 15000, true), 3, false)).isEqualTo(Outcome.QUARANTINE);
        assertThat(l.items().get(0)).containsEntry("reasonCode", "PG_TIMEOUT");
    }
}
