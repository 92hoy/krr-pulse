package com.krrpulse.sse;

import java.io.IOException;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * Fan-out of envelope events to every connected browser. Each SSE message uses the
 * eventType as the SSE "event" name and the JSON envelope as "data".
 */
@Component
public class SseHub {

    private static final Logger log = LoggerFactory.getLogger(SseHub.class);

    private final CopyOnWriteArrayList<SseEmitter> emitters = new CopyOnWriteArrayList<>();

    public SseEmitter subscribe() {
        SseEmitter emitter = new SseEmitter(0L); // no timeout
        emitters.add(emitter);
        emitter.onCompletion(() -> emitters.remove(emitter));
        emitter.onTimeout(() -> emitters.remove(emitter));
        emitter.onError(e -> emitters.remove(emitter));
        try {
            emitter.send(SseEmitter.event().comment("connected").reconnectTime(2000));
        } catch (IOException e) {
            emitters.remove(emitter);
        }
        return emitter;
    }

    public SseEnvelope publish(String eventType, String runId, long elapsedMs, Object payload) {
        SseEnvelope envelope = new SseEnvelope(
                "evt_" + UUID.randomUUID(),
                eventType,
                runId,
                Instant.now().toString(),
                elapsedMs,
                payload);
        for (SseEmitter emitter : emitters) {
            // SseEmitter is not safe for concurrent sends: serialize per emitter.
            synchronized (emitter) {
                try {
                    emitter.send(SseEmitter.event()
                            .id(envelope.eventId())
                            .name(eventType)
                            .data(envelope, MediaType.APPLICATION_JSON));
                } catch (Exception e) {
                    log.debug("Dropping SSE client: {}", e.toString());
                    emitters.remove(emitter);
                }
            }
        }
        return envelope;
    }

    /** Keeps proxies and browsers from closing idle streams. */
    @Scheduled(fixedRate = 15_000)
    public void heartbeat() {
        for (SseEmitter emitter : emitters) {
            synchronized (emitter) {
                try {
                    emitter.send(SseEmitter.event().comment("ping"));
                } catch (Exception e) {
                    emitters.remove(emitter);
                }
            }
        }
    }

    public int clientCount() {
        return emitters.size();
    }
}
