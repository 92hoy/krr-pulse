# KRR Pulse load tests (k6)

Two k6 scenarios against the local backend (`backend/`) and the Docker brokers (`docker/`).

| Script | What it measures |
| --- | --- |
| `orders-50vu.js` | 50 virtual users send 2,000 orders over HTTP (`POST /api/bench/orders`, one order per request). The backend publishes each order to all three brokers, and teardown waits until every broker has processed all 2,000. |
| `race-internal.js` | The dashboard's own race (`POST /api/race/start`): the backend's bounded worker pools publish 2,000 orders per broker. Runs 3 times by default. |

Both record, per broker: completion time (race start to the 2,000th processed order), average TPS,
and end-to-end latency p95/p99 (publish to processed, measured inside the backend). `DELAY_MS=50`
turns on the +50ms consumer delay first.

## Run

```bash
docker compose -f docker/docker-compose.yml up -d
(cd backend && ./gradlew bootRun) &
./load-test/run-all.sh                 # both scripts, delay 0 and 50ms; JSON in load-test/results/

# or one script with a local k6
k6 run -e DELAY_MS=50 load-test/orders-50vu.js
```

`run-all.sh` uses a local `k6` if it is installed, otherwise the `grafana/k6` Docker image with
`--network host` (Linux; on Docker Desktop set `BASE_URL=http://host.docker.internal:8080`).

Measured results are in [RESULTS.md](RESULTS.md).
