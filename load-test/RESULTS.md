# Measured results

Every number below is from a real run of `./load-test/run-all.sh`. The raw output is in
[results/run-log.txt](results/run-log.txt) and the k6 JSON summaries are in `results/`.

**Environment:** cloud Linux container, 4 vCPU (Intel Xeon @ 2.10GHz), 15 GB RAM. Kafka 3.9.1
(KRaft), Redis 7.4, RabbitMQ 4.1 in Docker on the same host; backend on Java 21; k6 v2.4.0.
This is **not** the Apple M-series / 16 GB machine the spec mentions. Run the script on your own
machine and replace these numbers before putting them in the root README.

Settings: 2,000 orders, 8 publisher threads per broker, 32 consumer workers per broker.

## 1. k6, 50 VUs, 2,000 orders over HTTP (`orders-50vu.js`)

| Broker | Completion (s) | Avg TPS | E2E p95 (ms) | Completion with +50ms (s) | E2E p95 with +50ms (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Redis Streams | 1.11 | 1,800 | 29.4 | 3.35 | 2,380.7 |
| Apache Kafka | 1.12 | 1,788 | 40.9 | 3.46 | 2,555.9 |
| RabbitMQ | 1.15 | 1,744 | 513.2 | 3.73 | 2,784.1 |

HTTP: 0 failed requests; `http_req_duration` avg 27.27ms / p95 82.16ms (no delay).

## 2. Built-in race, backend worker pools (`race-internal.js`, 3 runs each)

No consumer delay:

| Broker | Run 1 (s / TPS / p95 ms) | Run 2 | Run 3 |
| --- | --- | --- | --- |
| Apache Kafka | 0.04 / 51,958 / 22.7 | 0.07 / 29,424 / 57.4 | 0.03 / 58,132 / 23.3 |
| Redis Streams | 0.05 / 39,068 / 33.6 | 0.12 / 16,470 / 76.2 | 0.06 / 34,123 / 50.3 |
| RabbitMQ | 0.08 / 23,876 / 55.7 | 0.16 / 12,476 / 85.4 | 0.07 / 26,924 / 31.1 |

With +50ms consumer delay:

| Broker | Run 1 | Run 2 | Run 3 |
| --- | --- | --- | --- |
| Apache Kafka | 3.29 / 608 / 3,105.5 | 3.23 / 618 / 3,057.2 | 3.30 / 607 / 3,127.7 |
| Redis Streams | 3.29 / 609 / 3,119.6 | 3.29 / 608 / 3,126.8 | 3.29 / 608 / 3,124.3 |
| RabbitMQ | 3.19 / 627 / 3,000.1 | 3.18 / 629 / 2,995.0 | 3.18 / 629 / 3,012.5 |

## How to read this

- **With 50 VUs over HTTP, the HTTP ingest is the bottleneck.** All three brokers finish within
  0.04s of each other because they all wait for the same 2,000 requests. The broker difference
  shows in latency: RabbitMQ's p95 was 513ms here, against 29–41ms for Redis and Kafka.
- **With +50ms, consumer capacity is the bottleneck.** 32 workers × (1000 / 50ms) caps each broker at
  about 640 orders/s, so every broker lands near 3.2–3.7s. This measures the simulated work,
  not the broker.
- **Without delay, the built-in race is over in 30–160ms**, which is only one or two 120ms SSE
  ticks. Kafka finished first in all three runs here (producer batching with `linger.ms=2`, consumer
  fetches 500 records per poll). Run-to-run spread is large at this scale, so treat the order and
  not the exact TPS as the result.
- The spec's draft table (2,940 / 1,850 / 980 TPS) was not reproduced by these runs and should
  not be published as measured.
