package com.krrpulse.sse;

/** Standard envelope from spec section 4.1, shared with the frontend demo engine. */
public record SseEnvelope(
        String eventId,
        String eventType,
        String runId,
        String timestamp,
        long elapsedMs,
        Object payload) {
}
