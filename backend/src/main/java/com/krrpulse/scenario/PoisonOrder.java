package com.krrpulse.scenario;

import java.util.LinkedHashMap;
import java.util.Map;

/** Order used by the poison-message scenario. Wire format: batchId|orderId|productId|quantity|amount|pgTimeout */
public record PoisonOrder(String batchId, String orderId, String productId, int quantity, long amount, boolean pgTimeout) {

    public static final long UNIT_PRICE = 15_000;

    public String encode() {
        return String.join("|", batchId, orderId, productId, Integer.toString(quantity), Long.toString(amount),
                Boolean.toString(pgTimeout));
    }

    public static PoisonOrder decode(String raw) {
        String[] f = raw.split("\\|");
        return new PoisonOrder(f[0], f[1], f[2], Integer.parseInt(f[3]), Long.parseLong(f[4]), Boolean.parseBoolean(f[5]));
    }

    public Map<String, Object> rawPayload() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("orderId", orderId);
        m.put("productId", productId);
        m.put("quantity", quantity);
        m.put("amount", amount);
        return m;
    }

    public PoisonOrder sanitized() {
        return new PoisonOrder(batchId, orderId, productId, 1, UNIT_PRICE, false);
    }

    public PoisonOrder pgRecovered() {
        return new PoisonOrder(batchId, orderId, productId, quantity, amount, false);
    }

    public String dlqId() {
        return "dlq_" + orderId.toLowerCase().replace("-", "_");
    }
}
