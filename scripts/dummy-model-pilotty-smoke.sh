#!/usr/bin/env bash
set -euo pipefail

# Deterministic dummy model Pilotty smoke test.
#
# Drives a real Pi interactive TUI with the dummy provider/model and asserts the
# deterministic assistant text appears on screen. This is intentionally small;
# SDK/JSON/RPC tests cover detailed behavior.
#
# Usage:
#   bash scripts/dummy-model-pilotty-smoke.sh
#
# Optional env overrides:
#   PILOTTY_BIN=pilotty
#   LOG_DIR=.pi/dummy-model/pilotty-logs/<timestamp>
#   KEEP_SESSIONS=1

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

PILOTTY_BIN="${PILOTTY_BIN:-pilotty}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
SESSION="dummy-model-smoke-$STAMP"
LOG_DIR="${LOG_DIR:-$ROOT_DIR/.pi/dummy-model/pilotty-logs/$STAMP}"
EVENT_LOG="$LOG_DIR/events.log"
SCREEN_LOG="$LOG_DIR/screenshots.txt"
EXPECTED='Hello from the deterministic dummy model.'

mkdir -p "$LOG_DIR"

log() {
  printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "$EVENT_LOG"
}

snapshot() {
  local label="$1"
  log "snapshot: $label"
  {
    printf '\n\n===== %s | %s =====\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$label"
    "$PILOTTY_BIN" snapshot -s "$SESSION" --format text --settle 500 || true
  } | tee -a "$SCREEN_LOG" > "$LOG_DIR/$label.txt"
}

cleanup() {
  if [[ "${KEEP_SESSIONS:-0}" != "1" ]]; then
    log "cleaning up pilotty session $SESSION"
    "$PILOTTY_BIN" kill -s "$SESSION" >> "$EVENT_LOG" 2>&1 || true
  else
    log "KEEP_SESSIONS=1; leaving $SESSION running"
  fi
}
trap cleanup EXIT

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || { echo "Missing required command: $1" >&2; exit 1; }
}

require_cmd "$PILOTTY_BIN"
require_cmd pi

log "root=$ROOT_DIR"
log "log_dir=$LOG_DIR"
log "session=$SESSION"

"$PILOTTY_BIN" spawn \
  --name "$SESSION" \
  --cwd "$ROOT_DIR" \
  bash -lc 'PI_SKIP_VERSION_CHECK=1 PI_DUMMY_RULES="$PWD/packages/dummy-model/test/fixtures/basic-text.rules.json" pi --no-extensions -e ./packages/dummy-model/index.ts --provider dummy --model rulebot --no-session --no-context-files --no-skills --no-prompt-templates --no-themes' \
  | tee -a "$EVENT_LOG"

snapshot startup
sleep 2

log "sending prompt"
"$PILOTTY_BIN" type -s "$SESSION" "hello" | tee -a "$EVENT_LOG"
"$PILOTTY_BIN" key -s "$SESSION" Enter | tee -a "$EVENT_LOG"

log "waiting for deterministic response"
for i in {1..30}; do
  text="$($PILOTTY_BIN snapshot -s "$SESSION" --format text --settle 500 || true)"
  if grep -Fq "$EXPECTED" <<<"$text"; then
    printf '%s\n' "$text" > "$LOG_DIR/response-found.txt"
    snapshot response-found
    log "found expected response"
    exit 0
  fi
  if (( i % 5 == 0 )); then snapshot "waiting-$i"; fi
  sleep 1
done

snapshot response-timeout
echo "Did not find expected response: $EXPECTED" >&2
exit 1
