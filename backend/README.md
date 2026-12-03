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
origins. Browsers allow an `https` page to call `http://localhost`, so the Pages site can switch to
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
that its SSE events carry.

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
| POST | `/api/kafka/replay` | `{fromOffset: 1000}` | Re-reads the last race's orders from index `fromOffset` (0-based) |
| POST | `/api/redis/spike` | `{count: 10000}` | Pipelined burst into `krr:spike` with exact `MAXLEN 5000` |
| POST | `/api/rabbitmq/poison` | `{badCount: 50, goodCount: 150}` | Publishes good and poison orders to the DLQ demo queue |
| POST | `/api/rabbitmq/dlq/replay` | | Drains the DLQ, repairs, re-publishes |
| GET | `/api/rabbitmq/dlq` | | Current DLQ items and summary |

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
| `KAFKA_REPLAY_PROGRESS` | `{fromOffset, currentOffset, processedCount, totalCount, progressPercent, partitions}` |
| `KAFKA_REPLAY_COMPLETED` | `{fromOffset, totalCount, processedCount, durationSec, avgTps, sourceRunId, partitions, feedMessage}` |
| `REDIS_SPIKE_PROGRESS` | `{count, publishedCount, processedCount, streamLength, maxLen, trimmedCount, avgLatencyMs, p99LatencyMs}` |
| `REDIS_SPIKE_COMPLETED` | same plus `durationMs`, `feedMessage` |
| `DLQ_RETRY_PROGRESS` | `{broker, summary}` while poison orders are retried |
| `DLQ_QUARANTINED` | spec 4.2-C `{broker, summary, items[]}` |
| `DLQ_REPLAY_COMPLETED` | spec 4.2-D `{replayId, totalCount, recoveredCount, stillFailedCount, remainingDlqCount, summary, results[]}`; `results[].status` is `RECOVERED` or `STILL_FAILED` |
| `CONSUMER_DELAY_CHANGED` | `{delayMs}` |
| `RUN_RESET` | `{consumerDelayMs}` |

## Signature scenarios

**Kafka offset replay.** The producer records the partition and offset of every order. Replay
starts a second consumer with no consumer group (so the race group's committed offsets stay as
they are), seeks each partition back to the first offset of order `#fromOffset+1` and re-reads up to
the end of that race.

**Redis spike.** Pipelines `count` `XADD`s with exact `MAXLEN 5000` into `krr:spike`, while a
reader on its own connection tails the stream with `XREAD BLOCK` and measures publish-to-read
latency. `trimmedCount` = length before + added − length after. Entries trimmed before the reader
reached them are never read, so `processedCount` can be lower than `count`.

**RabbitMQ DLQ.** `krr.dlq-demo.orders` is declared with `x-dead-letter-exchange`. A failed
order is re-published with an `x-retry-count` header and backoff (40/80/120ms); after 3 retries it is
rejected with `requeue=false` and RabbitMQ routes it to `krr.dlq-demo.dlq`. Failure reasons:
`NEGATIVE_QUANTITY` (validation) and `PG_TIMEOUT` (a **simulated** payment gateway that answers after
240ms against an 80ms client timeout). DLQ replay sets negative quantities to 1 and re-publishes;
for `PG_TIMEOUT` orders the simulated gateway is back up except for a 10% chance per order, and
those stay in the DLQ.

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
| `krr.rabbitmq.host` / `port` | `localhost` / `5672` |
