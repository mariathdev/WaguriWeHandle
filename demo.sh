#!/usr/bin/env bash
# Ambiente descartável com porta aleatória restrita ao computador local.
set -euo pipefail
cd "$(dirname "$0")"
unset DATABASE_URL TEST_DATABASE_URL WEHANDLE_WEBHOOK_SECRET
export NODE_ENV=test SERVER_HOST=127.0.0.1 CORS_ORIGIN=http://127.0.0.1:9200
export POSTGRES_PASSWORD
POSTGRES_PASSWORD=$(bun -e 'console.log(crypto.randomUUID())')
db=$(docker run --rm --detach --publish 127.0.0.1::5432 \
  --env POSTGRES_PASSWORD --env POSTGRES_DB=waguri_test postgres:17-alpine)
trap 'docker stop "$db" >/dev/null' EXIT
port=$(docker port "$db" 5432/tcp)
export TEST_DATABASE_URL="postgresql://postgres:${POSTGRES_PASSWORD}@${port}/waguri_test?sslmode=disable"
export DATABASE_URL="$TEST_DATABASE_URL"
unset POSTGRES_PASSWORD
for attempt in {1..30}; do
  if docker exec "$db" pg_isready -q -h 127.0.0.1 -U postgres -d waguri_test; then break; fi
  sleep 1
done
docker exec "$db" pg_isready -q -h 127.0.0.1 -U postgres -d waguri_test
bun run test:preparar
bun run test
