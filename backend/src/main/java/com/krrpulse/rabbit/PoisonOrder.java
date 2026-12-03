package com.krrpulse.rabbit;

import java.util.LinkedHashMap;
import java.util.Map;

/** Order used by the DLQ card. Wire format: batchId|orderId|productId|quantity|amount|pgTimeout */
record PoisonOrder(String batchId, String orderId, String productId, int quantity, long amount, boolean pgTimeout) {

    static final long UNIT_PRICE = 15_000;

    String encode() {
        return String.join("|", batchId, orderId, productId, Integer.toString(quantity), Long.toString(amount),
                Boolean.toString(pgTimeout));
    }

    static PoisonOrder decode(String raw) {
        String[] f = raw.split("\\|");
        return new PoisonOrder(f[0], f[1], f[2], Integer.parseInt(f[3]), Long.parseLong(f[4]), Boolean.parseBoolean(f[5]));
    }

    Map<String, Object> rawPayload() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("orderId", orderId);
        m.put("productId", productId);
        m.put("quantity", quantity);
        m.put("amount", amount);
        return m;
    }

    PoisonOrder sanitized() {
        return new PoisonOrder(batchId, orderId, productId, 1, UNIT_PRICE, false);
    }

    PoisonOrder pgRecovered() {
        return new PoisonOrder(batchId, orderId, productId, quantity, amount, false);
    }
}
