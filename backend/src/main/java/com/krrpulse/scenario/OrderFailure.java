package com.krrpulse.scenario;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/** A business failure while processing a poison-scenario order. */
public class OrderFailure extends Exception {
    public static final long PG_TIMEOUT_MS = 80;

    public final String code;
    public final String label;

    public OrderFailure(String code, String label, String message) {
        super(message);
        this.code = code;
        this.label = label;
    }

    /**
     * The consumer's business logic, identical for every broker: validate the quantity, then call a
     * simulated payment gateway with an 80ms client timeout. A "down" gateway answers after 240ms.
     * It completes on the JDK's delay-scheduler thread instead of a pool, so slow calls never delay
     * healthy ones and a busy common pool cannot starve it.
     */
    public static void process(PoisonOrder order) throws OrderFailure {
        if (order.quantity() <= 0) {
            throw new OrderFailure("NEGATIVE_QUANTITY", "음수 수량",
                    "Order quantity must be greater than 0 (received: " + order.quantity() + ")");
        }
        long responseMs = order.pgTimeout() ? PG_TIMEOUT_MS * 3 : 2;
        CompletableFuture<Void> call = CompletableFuture.runAsync(() -> { },
                CompletableFuture.delayedExecutor(responseMs, TimeUnit.MILLISECONDS, Runnable::run));
        try {
            call.get(PG_TIMEOUT_MS, TimeUnit.MILLISECONDS);
        } catch (TimeoutException e) {
            throw new OrderFailure("PG_TIMEOUT", "PG 결제 타임아웃",
                    "Payment gateway did not respond within " + PG_TIMEOUT_MS + "ms");
        } catch (Exception e) {
            throw new OrderFailure("PG_TIMEOUT", "PG 결제 타임아웃", e.toString());
        }
    }
}
