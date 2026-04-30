#!/usr/bin/env sh
set -eu

cd "$(dirname "$0")/../apps/api"
ADDR="${ADDR:-:8080}" go run ./cmd/api
