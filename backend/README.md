# KRR Pulse backend

Spring Boot 4 (Java 21) service that races the same orders through Apache Kafka, Redis Streams and
RabbitMQ, runs each broker's signature scenario, and streams everything to the dashboard over SSE.
It runs only on your machine, next to the brokers in Docker. Nothing here is hosted.

## Run it

```bash
# from the repo root: Kafka (KRaft), Redis, RabbitMQ + management UI
docker compose -f docker/docker-compose.yml up -d

cd backend
./gradlew bootRun          # http://localhost:8080
```

- Health / LIVE detection: `curl localhost:8080/api/health`
- Live event stream: `curl -N localhost:8080/api/events`
- RabbitMQ console: http://localhost:15672 (guest / guest)
- Tests: `./gradlew test` (no brokers needed; connections are opened lazily)

The frontend dev server (`http://localhost:5173`) and `https://krr-pulse.hoy9209.workers.dev` are allowed by
CORS. Change `krr.cors.allowed-origin-patterns` in `src/main/resources/application.yml` for other
origins. Browsers allow an `https` page to call `http://localhost`, so the public site can switch to
LIVE mode when this backend runs on the viewer's own machine.

## How the race works

| Step | Implementation |
| --- | --- |
| Publish | One bounded worker pool per broker (`publisher-threads: 8`, queue `256`, `CallerRunsPolicy` for back-pressure). All three pools start on the same latch and publish orders `ORD-0001..ORD-2000`. |
| Kafka | Topic `krr.race.orders`, 3 partitions, `acks=1`. Consumer group `krr-race` with manual partition assignment; each poll batch is processed on the worker pool, then offsets are committed. |
| Redis Streams | `XADD` (async, Lettuce) to `krr:race:orders`; consumer group `krr-race` reads with `XREADGROUP BLOCK`, processes the batch, then `XACK`s it. |
| RabbitMQ | Queue `krr.race.orders` via the default exchange, one channel per publisher thread, no publisher confirms. Consumer uses manual ACK and prefetch 250. |
| Consume | Each broker has `consumer-concurrency: 32` processing workers. The "+50ms" switch makes every worker sleep 50ms per order (simulated business work). |
| Metrics | End-to-end latency per order = consume time − publish time (`System.nanoTime()`, same JVM). `backlogCount` = orders the broker accepted − orders processed. `currentTps` = processed over the last ~1s; avg TPS and duration are measured from race start to the 2,000th processed order. |
| Streaming | A 120ms ticker emits `RACE_PROGRESS` per broker, `RACE_MILESTONE` at 25/50/75%, and `RACE_FINISHED` with rank and p95 latency. |

Messages carry the `runId`, so a reset or a new race ignores leftovers from earlier runs.

With no consumer delay the race on a laptop usually finishes in well under a second, which is only a
few ticks. Turn on the +50ms delay to watch backlogs build up.

## REST API

All POST bodies are JSON and optional; defaults are shown. Every command answers with the `runId`
that its SSE events carry. Scenario commands run on all three brokers at once; each event carries
`payload.broker`.

| Method | Path | Body | Effect |
| --- | --- | --- | --- |
| GET | `/api/health` | | `{status: UP or DEGRADED, brokers: {KAFKA, REDIS_STREAMS, RABBITMQ}}` |
| GET | `/api/events` | | SSE stream (event name = `eventType`, data = envelope) |
| POST | `/api/race/start` | `{totalCount: 2000}` | Purges old backlog and starts a race |
| GET | `/api/race/status` | | Counters, durations, p50/p95/p99 latency per broker |
| POST | `/api/bench/start` | `{totalCount: 2000}` | Load-test run: opens a run without publishing |
| POST | `/api/bench/orders` | `{runId, seq}` | Load-test order: publishes order `seq` to all three brokers (202) |
| POST | `/api/control/delay` | `{delayMs: 50}` | Consumer delay, `0` to turn off |
| POST | `/api/reset` | | Stops tracking, purges race and DLQ queues, delay back to 0 |
| POST | `/api/replay` | `{fromOffset: 0}` | Re-reads the last race's orders from index `fromOffset` (0-based) on all three brokers |
| POST | `/api/spike` | `{count: 10000}` | Bursts `count` messages into all three brokers at once |
| POST | `/api/poison` | `{badCount: 50, goodCount: 150}` | Sends the same good and poison orders to all three brokers |
| POST | `/api/dlq/replay` | | Drains every broker's DLQ, repairs, re-publishes |
| GET | `/api/dlq` | | `{brokers: [{broker, summary, dlqDepth, items, mechanism}]}` |

Errors: `409` (e.g. replay before any race), `400` (bad parameters), `503` (a broker is unreachable).

## SSE events

Every event uses the envelope from the spec (section 4.1):

```json
{ "eventId": "evt_…", "eventType": "RACE_MILESTONE", "runId": "run_20261203_160100_a1b2",
  "timestamp": "2026-12-03T16:01:01.420Z", "elapsedMs": 1420, "payload": { } }
```

| eventType | payload |
| --- | --- |
| `RACE_STARTED` | `{totalCount, consumerDelayMs, brokers}` |
| `RACE_PROGRESS` | spec 4.2-A shape with `milestone: null`, every 120ms per broker |
| `RACE_MILESTONE` | spec 4.2-A, `milestone: {reached: true, stage: "25%", message}` |
| `RACE_FINISHED` | spec 4.2-B `{broker, rank, totalCount, durationSec, avgTps, p95LatencyMs, feedMessage}` |
| `REPLAY_PROGRESS` | `{broker, fromOffset, currentOffset, processedCount, totalCount, availableCount, supported, mechanism}` |
| `REPLAY_COMPLETED` | `{broker, fromOffset, totalCount, availableCount, processedCount, durationSec, avgTps, supported, mechanism, note, feedMessage}` |
| `SPIKE_PROGRESS` | `{broker, count, publishedCount, processedCount, retainedCount, maxLen, trimmedCount, avgLatencyMs, p99LatencyMs}` |
| `SPIKE_COMPLETED` | same plus `durationMs`, `note`, `feedMessage` |
| `DLQ_RETRY_PROGRESS` | `{broker, summary, mechanism}` while poison orders are retried |
| `DLQ_QUARANTINED` | spec 4.2-C `{broker, summary, items[], mechanism}` |
| `DLQ_REPLAY_COMPLETED` | spec 4.2-D plus `broker`, `mechanism`; `results[].status` is `RECOVERED` or `STILL_FAILED` |
| `CONSUMER_DELAY_CHANGED` | `{delayMs}` |
| `RUN_RESET` | `{consumerDelayMs}` |

## Scenarios, side by side on all three brokers

The same command runs on Kafka, Redis Streams and RabbitMQ in parallel. Each broker uses its own
native mechanism, so the results differ for real.

### Replay (`POST /api/replay`)

Re-reads orders of the last finished race that were already consumed.

| Broker | Mechanism | Result with `fromOffset: 0` |
| --- | --- | --- |
| Kafka | Producer records each order's (partition, offset). A second consumer with no consumer group seeks each partition back and re-reads the log; the race group's offsets are untouched. | 2,000 of 2,000 |
| Redis Streams | Entries stay in the stream after `XACK`, inside a memory window: once the race's consumer group has caught up, the stream is trimmed with `XTRIM MAXLEN 1500` (`krr.redis.race-retention`). Replay reads the race's ID range with `XRANGE`. | 1,500 of 2,000 (500 trimmed) |
| RabbitMQ | A classic queue deletes a message on ACK. Replay counts the queue and tries `basic.get`; there is nothing left. | 0 of 2,000 |

### Spike (`POST /api/spike`)

Bursts `count` messages while a consumer measures publish-to-read latency.

| Broker | Destination | Retained afterwards |
| --- | --- | --- |
| Kafka | topic `krr.spike` (3 partitions) | everything: consumed records stay in the log until `retention.ms` (`maxLen: null`) |
| Redis Streams | stream `krr:spike`, pipelined `XADD MAXLEN 5000` (exact) | the newest 5,000; older entries are trimmed |
| RabbitMQ | queue `krr.spike` with `x-max-length 5000`, `drop-head`, auto-ack consumer | what is still queued (usually 0, because delivered messages are deleted) |

### Poison messages and DLQ (`POST /api/poison`, `POST /api/dlq/replay`)

One generated set of orders (good, negative quantity, PG timeout) goes to all three brokers. The
business logic is shared (`PoisonLedger`): an order is retried up to 3 times with 40/80/120ms
backoff and then quarantined. Only the transport differs:

| Broker | Retry | Dead-lettering |
| --- | --- | --- |
| Kafka | consumer produces the order to `krr.poison.orders.retry` with an `x-retry-count` header | consumer produces it to `krr.poison.orders.DLT` (Kafka has no built-in DLQ) |
| Redis Streams | no `XACK`, so the entry stays in the consumer group's PEL; `XPENDING` + `XCLAIM` re-deliver it and raise its delivery count | after 4 deliveries: `XADD krr:poison:dlq` + `XACK` |
| RabbitMQ | consumer re-publishes with an `x-retry-count` header and ACKs the failed delivery | `basic.reject(requeue=false)`; the queue's dead-letter exchange routes it to `krr.poison.dlq` |

`PG_TIMEOUT` uses a **simulated** payment gateway (answers after 240ms against an 80ms client timeout).
DLQ replay sets negative quantities to 1 and re-publishes; for PG timeouts the simulated gateway is back
up except for a 10% chance per order, decided once per order, so all three brokers see the same
outcome. A result counts as `RECOVERED` only after the broker's consumer has really processed it.

## Configuration

`src/main/resources/application.yml`, overridable with environment variables
(e.g. `KRR_RACE_CONSUMER_CONCURRENCY=16`):

| Key | Default |
| --- | --- |
| `krr.race.total-count` | 2000 |
| `krr.race.publisher-threads` | 8 |
| `krr.race.consumer-concurrency` | 32 |
| `krr.race.tick-ms` | 120 |
| `krr.kafka.bootstrap-servers` | `localhost:9092` |
| `krr.redis.uri` | `redis://localhost:6379` |
| `krr.redis.race-retention` | 1500 |
| `krr.redis.spike-max-len` | 5000 |
| `krr.rabbitmq.host` / `port` | `localhost` / `5672` |
