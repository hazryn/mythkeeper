#!/usr/bin/env bash
# Starts the whole table on this machine: Postgres and Caddy (docker), the voice service, the API and the web app. Logs go to logs/*.log; Ctrl+C stops what this script started.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
mkdir -p logs

docker compose -f infrastructure/compose.yaml up -d

pids=()
cleanup() {
  echo
  echo "Zatrzymuję Mythkeepera..."
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM

(cd services/voice && set -a && . "$ROOT/.env" && set +a && exec uv run uvicorn app.main:app --host 127.0.0.1 --port 5062) >logs/voice.log 2>&1 &
pids+=($!)
pnpm --filter @mythkeeper/engine build >/dev/null
(cd apps/api && exec pnpm dev) >logs/api.log 2>&1 &
pids+=($!)
(cd apps/web && exec pnpm dev) >logs/web.log 2>&1 &
pids+=($!)

ip=$(hostname -I | awk '{print $1}')
for _ in $(seq 1 60); do
  if curl -sk -o /dev/null "https://127.0.0.1:5065/api/health" && curl -sk -o /dev/null -w '%{http_code}' "https://127.0.0.1:5065/" | grep -q 200; then
    echo "Mythkeeper gotowy: https://${ip}:5065  (logi: logs/voice.log, logs/api.log, logs/web.log)"
    break
  fi
  sleep 1
done

wait
