package com.krrpulse.race;

/**
 * Compact wire format for race orders: {@code runId|seq|publishNanos}. All producers and consumers
 * live in the same JVM, so System.nanoTime() gives a monotonic end-to-end latency.
 */
public record OrderMessage(String runId, int seq, long publishNanos) {

    public String encode() {
        return runId + '|' + seq + '|' + publishNanos;
    }

    public String orderId() {
        return orderId(seq);
    }

    public static String orderId(int seq) {
        return String.format("ORD-%04d", seq);
    }

    public static OrderMessage decode(String raw) {
        String[] parts = raw.split("\\|");
        if (parts.length != 3) {
            return null;
        }
        try {
            return new OrderMessage(parts[0], Integer.parseInt(parts[1]), Long.parseLong(parts[2]));
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
