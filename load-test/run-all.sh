#!/usr/bin/env bash
# Runs every k6 scenario against a local backend and keeps the JSON summaries in load-test/results/.
# Uses a local k6 if installed, otherwise the grafana/k6 Docker image (host network, Linux).
set -euo pipefail
cd "$(dirname "$0")"
BASE_URL="${BASE_URL:-http://localhost:8080}"
mkdir -p results

k6run() {
  local script="$1"; shift
  if command -v k6 >/dev/null 2>&1; then
    k6 run -q -e BASE_URL="$BASE_URL" -e RESULT_DIR=results -e SCRIPT_NAME="${script%.js}" "$@" "$script"
  else
    docker run --rm -i -u "$(id -u):$(id -g)" --network host -v "$PWD":/scripts -w /scripts grafana/k6:latest \
      run -q -e BASE_URL="$BASE_URL" -e RESULT_DIR=results -e SCRIPT_NAME="${script%.js}" "$@" "$script"
  fi
}

for delay in 0 50; do
  k6run orders-50vu.js -e DELAY_MS="$delay"
  k6run race-internal.js -e DELAY_MS="$delay" -e RUNS=3
done
