#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

log() { printf '\n==> %s\n' "$*"; }

log "typecheck"
bun run typecheck

log "package tests"
bun run test

log "dummy-model CLI/RPC smoke"
bun run test:dummy-model:cli

log "Pi RPC extension smoke"
bun run test:pi-rpc

log "Improvement Kit RPC command smoke"
bun run test:improvement-kit:rpc

log "generated artifact guard"
bash scripts/check-generated-artifacts.sh

log "local test gate passed"
