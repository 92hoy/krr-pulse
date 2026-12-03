package com.krrpulse.scenario;

import java.util.List;

import com.krrpulse.race.Broker;

/**
 * Transport side of the poison-message scenario for one broker: main destination, a consumer that
 * calls {@link PoisonLedger#handle} and retries or dead-letters accordingly, and a DLQ.
 */
public interface PoisonAdapter {
    Broker broker();

    String mechanism();

    void ensureReady() throws Exception;

    /** Empties the main destination and the DLQ, installs the ledger, publishes the orders. */
    void start(PoisonLedger ledger, List<PoisonOrder> orders) throws Exception;

    /** Takes every order out of the DLQ (for replay). */
    List<PoisonOrder> drainDlq() throws Exception;

    /** Re-publishes a repaired order to the main destination, marked as a replay. */
    void republish(PoisonOrder order, String replayId) throws Exception;

    /** Puts an order that is still failing back into the DLQ. */
    void returnToDlq(PoisonOrder order) throws Exception;

    long dlqDepth();

    void reset();
}
