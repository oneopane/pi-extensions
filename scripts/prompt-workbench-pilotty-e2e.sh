#!/usr/bin/env bash
set -euo pipefail

# Prompt Workbench Codex structured-output Pilotty E2E verification.
#
# This script drives real Pi TUI sessions through pilotty, calls real models,
# and logs every terminal "screenshot" as pilotty snapshots.
#
# Usage:
#   RUN_REAL_MODEL_CANARIES=1 bash scripts/prompt-workbench-pilotty-e2e.sh
#
# This is an opt-in real-provider canary. It is intentionally not part of
# default tests or deterministic CI.
#
# Optional env overrides:
#   PILOTTY_BIN=pilotty
#   CODEX_MODEL=openai-codex/gpt-5.5
#   UNSUPPORTED_MODEL=github-copilot/gemini-2.5-pro
#   LOG_DIR=.pi/prompt-workbench/e2e-logs/<timestamp>  # prefer a temp/out-of-repo path in CI
#   KEEP_SESSIONS=1   # do not kill pilotty sessions on exit

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

PILOTTY_BIN="${PILOTTY_BIN:-pilotty}"
CODEX_MODEL="${CODEX_MODEL:-openai-codex/gpt-5.5}"
UNSUPPORTED_MODEL="${UNSUPPORTED_MODEL:-github-copilot/gemini-2.5-pro}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
LOG_DIR="${LOG_DIR:-$ROOT_DIR/.pi/prompt-workbench/e2e-logs/$STAMP}"
SCREEN_LOG="$LOG_DIR/screenshots.txt"
EVENT_LOG="$LOG_DIR/events.log"
SESSION_CODEX="pw-e2e-$STAMP"
SESSION_UNSUPPORTED="pw-unsupported-$STAMP"

if [[ "${RUN_REAL_MODEL_CANARIES:-0}" != "1" ]]; then
  echo "Prompt Workbench Pilotty E2E is a real-model canary; set RUN_REAL_MODEL_CANARIES=1 to run." >&2
  exit 0
fi

mkdir -p "$LOG_DIR"

log() {
  printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "$EVENT_LOG"
}

snapshot() {
  local session="$1"
  local label="$2"
  local safe_label
  safe_label="$(printf '%s' "$label" | tr -cs 'A-Za-z0-9._-' '_')"
  log "snapshot: session=$session label=$label"
  {
    printf '\n\n===== %s | %s | %s =====\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$session" "$label"
    "$PILOTTY_BIN" snapshot -s "$session" --format text --settle 1000 || true
  } | tee -a "$SCREEN_LOG" > "$LOG_DIR/${session}-${safe_label}.txt"
  "$PILOTTY_BIN" snapshot -s "$session" --format full --settle 250 > "$LOG_DIR/${session}-${safe_label}.json" || true
}

kill_session() {
  local session="$1"
  "$PILOTTY_BIN" kill -s "$session" >> "$EVENT_LOG" 2>&1 || true
}

cleanup() {
  if [[ "${KEEP_SESSIONS:-0}" != "1" ]]; then
    log "cleaning up pilotty sessions"
    kill_session "$SESSION_CODEX"
    kill_session "$SESSION_UNSUPPORTED"
  else
    log "KEEP_SESSIONS=1; leaving pilotty sessions running"
  fi
}
trap cleanup EXIT

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || { echo "Missing required command: $1" >&2; exit 1; }
}

require_cmd "$PILOTTY_BIN"
require_cmd pi
require_cmd jq

log "root=$ROOT_DIR"
log "log_dir=$LOG_DIR"
log "codex_model=$CODEX_MODEL unsupported_model=$UNSUPPORTED_MODEL"
"$PILOTTY_BIN" list-sessions | tee -a "$EVENT_LOG"

# Start Codex Prompt Workbench session.
log "spawning Codex Pi TUI session: $SESSION_CODEX"
"$PILOTTY_BIN" spawn \
  --name "$SESSION_CODEX" \
  --cwd "$ROOT_DIR" \
  bash -lc 'PROMPT_WORKBENCH_DEBUG_STRUCTURED_OUTPUT=1 PROMPT_WORKBENCH_RECIPE_PATHS="$PWD/packages/prompt-workbench/recipe-packs/current-presets" pi --model '"$CODEX_MODEL"' --thinking low --extension ./packages/prompt-workbench/index.ts --no-context-files --no-skills --no-prompt-templates --no-themes --no-session' \
  | tee -a "$EVENT_LOG"
snapshot "$SESSION_CODEX" "codex-startup"

# Generate an improved prompt through the real Codex structured-output path.
PROMPT='/prompt:improve make this a read-only investigation prompt for checking whether a repo has stale TODO comments; do not edit files'
log "typing prompt improve command"
"$PILOTTY_BIN" type -s "$SESSION_CODEX" "$PROMPT" | tee -a "$EVENT_LOG"
"$PILOTTY_BIN" key -s "$SESSION_CODEX" Enter | tee -a "$EVENT_LOG"
snapshot "$SESSION_CODEX" "codex-workbench-review"

log "starting generation"
"$PILOTTY_BIN" key -s "$SESSION_CODEX" Enter | tee -a "$EVENT_LOG"
snapshot "$SESSION_CODEX" "codex-generating-start"

log "waiting for generation preview to finish"
for i in {1..90}; do
  txt="$($PILOTTY_BIN snapshot -s "$SESSION_CODEX" --format text --settle 500 || true)"
  if ! grep -q 'generating in progress' <<<"$txt" && grep -Eq 'Improved prompt preview|\[Enter\] accept|Lint: pass' <<<"$txt"; then
    printf '%s\n' "$txt" > "$LOG_DIR/${SESSION_CODEX}-codex-preview-finished.txt"
    {
      printf '\n\n===== %s | %s | codex-preview-finished =====\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$SESSION_CODEX"
      printf '%s\n' "$txt"
    } >> "$SCREEN_LOG"
    break
  fi
  if (( i % 10 == 0 )); then snapshot "$SESSION_CODEX" "codex-generating-$i"; fi
  sleep 3
done
snapshot "$SESSION_CODEX" "codex-preview"

log "accepting generated prompt"
"$PILOTTY_BIN" key -s "$SESSION_CODEX" Enter | tee -a "$EVENT_LOG"
snapshot "$SESSION_CODEX" "codex-after-accept"

# Verify debug JSONL from the real generation.
DEBUG_FILE="$(ls -t .pi/prompt-workbench/debug/structured-output-*.jsonl | head -1)"
log "debug_file=$DEBUG_FILE"
cp "$DEBUG_FILE" "$LOG_DIR/structured-output-debug.jsonl"

log "extracting structured-output evidence"
jq -c '
  select(.type == "adapter_selected" or .type == "payload_after" or .type == "final_message" or .type == "structured_extracted" or .type == "structured_resolution")
  | {type, data}
' "$DEBUG_FILE" > "$LOG_DIR/structured-output-evidence.jsonl"

jq -e 'select(.type == "adapter_selected" and .data.adapterId == "openai-codex-responses" and .data.strategy == "payload_hook_named_tool_choice")' "$DEBUG_FILE" >/dev/null
jq -e 'select(.type == "payload_after" and .data.payload.tool_choice.type == "function" and .data.payload.tool_choice.name == "prompt_workbench_output")' "$DEBUG_FILE" >/dev/null
jq -e 'select(.type == "final_message" and (.data.content[]? | select(.type == "toolCall" and .name == "prompt_workbench_output")))' "$DEBUG_FILE" >/dev/null
jq -e 'select(.type == "structured_extracted" and .data.extractedStructured.captureMethod == "provider_tool_call" and .data.extractedStructured.metadata.toolCallsFound == 1 and .data.extractedStructured.metadata.assistantTextFallbackUsed == false and .data.extractedStructured.metadata.synthesized == false)' "$DEBUG_FILE" >/dev/null
jq -e 'select(.type == "structured_extracted" and (.data.extractedStructured.diagnostics[]? | select(.code == "artifact-item-dropped" and (.path | startswith("$.contextUsageClaims")))))' "$DEBUG_FILE" >/dev/null
log "structured-output debug assertions passed"

# Export and verify the prompt artifact.
EXPORT_DIR="/tmp/prompt-workbench-e2e-export-$STAMP"
rm -rf "$EXPORT_DIR"
log "exporting artifact to $EXPORT_DIR"
"$PILOTTY_BIN" type -s "$SESSION_CODEX" "/prompt:export --format artifact-json --output $EXPORT_DIR/" | tee -a "$EVENT_LOG"
"$PILOTTY_BIN" key -s "$SESSION_CODEX" Enter | tee -a "$EVENT_LOG"
snapshot "$SESSION_CODEX" "codex-export"

ARTIFACT_FILE="$(find "$EXPORT_DIR" -maxdepth 1 -type f -name '*-artifact.json' | head -1)"
if [[ -z "$ARTIFACT_FILE" ]]; then
  echo "No exported artifact found in $EXPORT_DIR" >&2
  exit 1
fi
log "artifact_file=$ARTIFACT_FILE"
cp "$ARTIFACT_FILE" "$LOG_DIR/exported-artifact.json"
jq -e '.provenance.outputChannelUsed == "structuredOutputChannel" and .provenance.parserMode == "structured-artifact-draft" and (.intent.objective | length > 0) and (.acceptanceCriteria | length > 0) and (.verification | length > 0) and (.finalPromptCandidate | contains("read-only")) and .exportPrivacy.rawCaptureIncluded == false and .exportPrivacy.contextExcerptsIncluded == false' "$ARTIFACT_FILE" >/dev/null
log "artifact export assertions passed"

# Recipe doctor check.
log "running /prompt:recipes doctor"
"$PILOTTY_BIN" type -s "$SESSION_CODEX" '/prompt:recipes doctor' | tee -a "$EVENT_LOG"
"$PILOTTY_BIN" key -s "$SESSION_CODEX" Enter | tee -a "$EVENT_LOG"
snapshot "$SESSION_CODEX" "codex-recipes-doctor"
"$PILOTTY_BIN" snapshot -s "$SESSION_CODEX" --format text --settle 1000 | grep -Eq '/prompt:prd|/prompt:investigate|Target profiles'
log "recipes doctor assertions passed"

# Unsupported model check: must fail early before model generation.
log "spawning unsupported-model Pi TUI session: $SESSION_UNSUPPORTED"
"$PILOTTY_BIN" spawn \
  --name "$SESSION_UNSUPPORTED" \
  --cwd "$ROOT_DIR" \
  bash -lc 'PROMPT_WORKBENCH_DEBUG_STRUCTURED_OUTPUT=1 pi --model '"$UNSUPPORTED_MODEL"' --extension ./packages/prompt-workbench/index.ts --no-context-files --no-skills --no-prompt-templates --no-themes --no-session' \
  | tee -a "$EVENT_LOG"
snapshot "$SESSION_UNSUPPORTED" "unsupported-startup"

log "running unsupported prompt improve command"
"$PILOTTY_BIN" type -s "$SESSION_UNSUPPORTED" '/prompt:improve make a concise prompt' | tee -a "$EVENT_LOG"
"$PILOTTY_BIN" key -s "$SESSION_UNSUPPORTED" Enter | tee -a "$EVENT_LOG"
snapshot "$SESSION_UNSUPPORTED" "unsupported-review"
"$PILOTTY_BIN" key -s "$SESSION_UNSUPPORTED" Enter | tee -a "$EVENT_LOG"
snapshot "$SESSION_UNSUPPORTED" "unsupported-failure"
"$PILOTTY_BIN" snapshot -s "$SESSION_UNSUPPORTED" --format text --settle 1000 | grep -F 'Prompt Workbench structured output currently supports OpenAI Codex Responses only.' >/dev/null
log "unsupported-model assertion passed"

log "E2E COMPLETE"
log "screenshots_text=$SCREEN_LOG"
log "per_snapshot_files=$LOG_DIR"
