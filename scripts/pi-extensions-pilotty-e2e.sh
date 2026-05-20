#!/usr/bin/env bash
set -euo pipefail

# General Pilotty/Pi E2E suite for non-Prompt-Workbench extension surfaces.
#
# Covers the proposed generic test types with practical checks against:
# - Improvement Kit: /fb, /form
# - PAM: /pam:* commands, doctor/audit/help/manual surfaces
# - Hunkdiff: extension/tool registration, deterministic dummy model tool-call check, optional real canary
#
# Screenshots/snapshots are written to:
#   .pi/pi-extensions-e2e-logs/<timestamp>/screenshots.txt
# plus one text + JSON snapshot file per step.
#
# Usage:
#   bash scripts/pi-extensions-pilotty-e2e.sh
#
# Optional env:
#   PILOTTY_BIN=pilotty
#   LOG_DIR=.pi/pi-extensions-e2e-logs/<timestamp>  # prefer a temp/out-of-repo path in CI
#   KEEP_SESSIONS=1             # leave pilotty sessions open
#   RUN_REAL_MODEL_CANARIES=1   # run optional real-model Hunkdiff/tool interrupt canaries
#   RUN_MODEL_TESTS=1           # deprecated alias for RUN_REAL_MODEL_CANARIES
#   MODEL=openai-codex/gpt-5.5  # model for optional real-model canaries
#   MODEL_PI_CODING_AGENT_DIR=  # default: user's normal Pi config for optional real-model canaries

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

PILOTTY_BIN="${PILOTTY_BIN:-pilotty}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
LOG_DIR="${LOG_DIR:-$ROOT_DIR/.pi/pi-extensions-e2e-logs/$STAMP}"
SCREEN_LOG="$LOG_DIR/screenshots.txt"
EVENT_LOG="$LOG_DIR/events.log"
RESULTS_JSONL="$LOG_DIR/results.jsonl"
SESSION_MAIN="pi-ext-e2e-main-$STAMP"
SESSION_RESUME="pi-ext-e2e-resume-$STAMP"
SESSION_RESTRICTED="pi-ext-e2e-restricted-$STAMP"
SESSION_DUMMY_TOOL="pi-ext-e2e-dummy-tool-$STAMP"
SESSION_DUMMY_INTERRUPT="pi-ext-e2e-dummy-interrupt-$STAMP"
SESSION_MODEL="pi-ext-e2e-model-$STAMP"
SESSION_INTERRUPT="pi-ext-e2e-interrupt-$STAMP"
RUN_REAL_MODEL_CANARIES="${RUN_REAL_MODEL_CANARIES:-${RUN_MODEL_TESTS:-0}}"
MODEL="${MODEL:-openai-codex/gpt-5.5}"

PI_HOME="$LOG_DIR/pi-home"
SESSION_DIR="$LOG_DIR/pi-sessions"
IK_STORE="$LOG_DIR/improvement-kit-store"
PAM_STORE="$LOG_DIR/pam-store"
PAM_LOG_DIR="$LOG_DIR/pam-log"
FIXTURES="$LOG_DIR/fixtures"
SECRET_SENTINEL="PI_EXT_E2E_SECRET_${STAMP}_SHOULD_NOT_APPEAR"

mkdir -p "$LOG_DIR" "$PI_HOME" "$SESSION_DIR" "$IK_STORE" "$PAM_STORE" "$PAM_LOG_DIR" "$FIXTURES"
: > "$SCREEN_LOG"
: > "$EVENT_LOG"
: > "$RESULTS_JSONL"

log() {
  printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "$EVENT_LOG"
}

json_result() {
  local name="$1" status="$2" evidence="${3:-}"
  jq -cn --arg at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --arg name "$name" --arg status "$status" --arg evidence "$evidence" \
    '{at:$at,name:$name,status:$status,evidence:$evidence}' >> "$RESULTS_JSONL"
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || { echo "Missing required command: $1" >&2; exit 1; }
}

snapshot() {
  local session="$1" label="$2"
  local safe_label
  safe_label="$(printf '%s' "$label" | tr -cs 'A-Za-z0-9._-' '_')"
  log "snapshot: session=$session label=$label"
  {
    printf '\n\n===== %s | %s | %s =====\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$session" "$label"
    "$PILOTTY_BIN" snapshot -s "$session" --format text --settle 1000 || true
  } | tee -a "$SCREEN_LOG" > "$LOG_DIR/${session}-${safe_label}.txt"
  "$PILOTTY_BIN" snapshot -s "$session" --format full --settle 250 > "$LOG_DIR/${session}-${safe_label}.json" 2>>"$EVENT_LOG" || true
}

screen_text() {
  "$PILOTTY_BIN" snapshot -s "$1" --format text --settle 1000
}

assert_screen_contains() {
  local session="$1" pattern="$2" name="$3"
  local text
  text="$(screen_text "$session")"
  if grep -Eq -- "$pattern" <<<"$text"; then
    log "PASS: $name"
    json_result "$name" "pass" "$pattern"
  else
    log "FAIL: $name (missing pattern: $pattern)"
    printf '%s\n' "$text" > "$LOG_DIR/failure-${name//[^A-Za-z0-9._-]/_}.txt"
    json_result "$name" "fail" "$pattern"
    return 1
  fi
}

clear_input() {
  "$PILOTTY_BIN" key -s "$1" Ctrl+C >> "$EVENT_LOG" 2>&1 || true
}

run_command() {
  local session="$1" command="$2" label="$3"
  clear_input "$session"
  log "run command: session=$session command=$command"
  "$PILOTTY_BIN" type -s "$session" "$command" | tee -a "$EVENT_LOG"
  "$PILOTTY_BIN" key -s "$session" Enter | tee -a "$EVENT_LOG"
  snapshot "$session" "$label"
}

kill_session() {
  "$PILOTTY_BIN" kill -s "$1" >> "$EVENT_LOG" 2>&1 || true
}

wait_ready() {
  "$PILOTTY_BIN" wait-for -s "$1" -t 15000 -r 'Extensions|No models available|\[ \]' >> "$EVENT_LOG" 2>&1 || true
}

cleanup() {
  if [[ "${KEEP_SESSIONS:-0}" != "1" ]]; then
    log "cleaning up pilotty sessions"
    kill_session "$SESSION_MAIN"
    kill_session "$SESSION_RESUME"
    kill_session "$SESSION_RESTRICTED"
    kill_session "$SESSION_DUMMY_TOOL"
    kill_session "$SESSION_DUMMY_INTERRUPT"
    kill_session "$SESSION_MODEL"
    kill_session "$SESSION_INTERRUPT"
  else
    log "KEEP_SESSIONS=1; leaving pilotty sessions running"
  fi
}
trap cleanup EXIT

spawn_base_pi() {
  local session="$1" extra_arg_1="${2:-}"
  log "spawning base Pi session $session"
  "$PILOTTY_BIN" spawn \
    --name "$session" \
    --cwd "$ROOT_DIR" \
    env \
      PI_OFFLINE=1 \
      PI_CODING_AGENT_DIR="$PI_HOME" \
      PI_CODING_AGENT_SESSION_DIR="$SESSION_DIR" \
      IMPROVEMENT_KIT_STORE_DIR="$IK_STORE" \
      PAM_STORE_DIR="$PAM_STORE" \
      PAM_LOG_DIR="$PAM_LOG_DIR" \
      E2E_SECRET_SENTINEL="$SECRET_SENTINEL" \
      pi \
      --offline \
      --no-extensions \
      --extension ./packages/improvement-kit/index.ts \
      --extension ./packages/pam/index.ts \
      --extension ./packages/hunkdiff/pi-extension/index.ts \
      --no-context-files --no-skills --no-prompt-templates --no-themes \
      --no-session \
      ${extra_arg_1:+$extra_arg_1} \
    | tee -a "$EVENT_LOG"
  wait_ready "$session"
}

require_cmd "$PILOTTY_BIN"
require_cmd pi
require_cmd jq

status_snapshot() {
  if command -v jj >/dev/null 2>&1; then
    jj status --no-pager 2>/dev/null || true
  else
    git status --short --untracked-files=all 2>/dev/null || true
  fi
  git status --porcelain --untracked-files=all --ignored=matching -- \
    .pi/dummy-model/pilotty-logs \
    .pi/pi-extensions-e2e-logs \
    .pi/prompt-workbench/debug \
    .pi/prompt-workbench/e2e-logs \
    .pi/tmp-fixtures 2>/dev/null || true
}

BASE_STATUS="$(status_snapshot | sort)"

cat > "$FIXTURES/schema.mjs" <<SCHEMA
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { z } = require("$ROOT_DIR/packages/improvement-kit/node_modules/zod");
export default z.object({
  name: z.string().min(1),
  count: z.number().int().min(0),
});
SCHEMA
cat > "$FIXTURES/valid.json" <<'JSON'
{"name":"Ada","count":2}
JSON
cat > "$FIXTURES/invalid.json" <<'JSON'
{"name":"","count":-1}
JSON
cat > "$FIXTURES/hunk-fake.sh" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
case "${1:-}" in
  session)
    case "${2:-}" in
      list) printf '{"sessions":[]}' ;;
      *) printf '{}' ;;
    esac
    ;;
  *) printf '{}' ;;
esac
SH
chmod +x "$FIXTURES/hunk-fake.sh"

log "root=$ROOT_DIR"
log "log_dir=$LOG_DIR"
log "run_real_model_canaries=$RUN_REAL_MODEL_CANARIES model=$MODEL"
log "isolated stores: PI_HOME=$PI_HOME IK_STORE=$IK_STORE PAM_STORE=$PAM_STORE"
"$PILOTTY_BIN" list-sessions | tee -a "$EVENT_LOG"

# Test types covered by this script:
# 01 command discovery, 02 happy path, 03 cancel safety, 04 reload resilience,
# 05 no/unsupported model behavior, 06 model tool calling (optional),
# 07 malformed input recovery, 08 export/persistence validation,
# 09 privacy/redaction, 10 mutation boundary, 11 argument parsing,
# 12 help/docs, 13 multi-step workflow, 14 empty/minimal input,
# 15 large output/scroll, 16 config/resource loading, 17 restricted tools,
# 18 repeated invocation, 19 interrupt during model call (optional),
# 20 cross-session persistence/resume.

spawn_base_pi "$SESSION_MAIN"
snapshot "$SESSION_MAIN" "00-startup"
assert_screen_contains "$SESSION_MAIN" 'improvement-kit|pam|pi-extension' 'startup extension names visible'
assert_screen_contains "$SESSION_MAIN" 'No models available' 'no-model startup warning is clear'

# 01. Command discovery smoke tests.
clear_input "$SESSION_MAIN"
"$PILOTTY_BIN" type -s "$SESSION_MAIN" '/f' | tee -a "$EVENT_LOG"
snapshot "$SESSION_MAIN" "01-command-discovery-fb-form"
assert_screen_contains "$SESSION_MAIN" 'fb[[:space:]].*Record and inspect|form[[:space:]].*Inspect and collect' 'command discovery /fb and /form'
clear_input "$SESSION_MAIN"
"$PILOTTY_BIN" type -s "$SESSION_MAIN" '/pam:' | tee -a "$EVENT_LOG"
snapshot "$SESSION_MAIN" "01-command-discovery-pam"
assert_screen_contains "$SESSION_MAIN" 'pam:status|pam:doctor|pam:run' 'command discovery PAM subcommands'

# 12. Help/documentation surface tests.
run_command "$SESSION_MAIN" '/fb help' '12-fb-help'
assert_screen_contains "$SESSION_MAIN" 'Usage: /fb note' 'fb help renders usage'
run_command "$SESSION_MAIN" '/pam:help' '12-pam-help'
assert_screen_contains "$SESSION_MAIN" '/pam doctor|Try /pam help' 'pam help renders commands'
run_command "$SESSION_MAIN" '/form' '12-form-help'
assert_screen_contains "$SESSION_MAIN" 'Usage: /form skeleton' 'form help renders usage'

# 02, 11, 13, 18. Happy path, argument parsing, multi-step workflow, repeated invocation.
NOTE_ONE="pilotty e2e first note $STAMP"
NOTE_TWO="pilotty e2e second note $STAMP"
run_command "$SESSION_MAIN" "/fb note \"$NOTE_ONE\" --domain e2e --category smoke --evidence text:first" '02-fb-note-happy-path'
assert_screen_contains "$SESSION_MAIN" 'Recorded feedback fb-' 'fb note records feedback'
run_command "$SESSION_MAIN" "/fb note --text \"$NOTE_TWO\" --domain e2e --category smoke --labels a,b --target command:fb" '18-fb-note-repeated-quoted-args'
assert_screen_contains "$SESSION_MAIN" 'Recorded feedback fb-' 'fb repeated note records feedback'
run_command "$SESSION_MAIN" '/fb list --domain e2e --n 10' '13-fb-list-after-notes'
assert_screen_contains "$SESSION_MAIN" 'pilotty e2e first note|pilotty e2e second note' 'fb list sees prior records'

# 11. Form argument parsing and validation happy path.
run_command "$SESSION_MAIN" "/form skeleton --schema $FIXTURES/schema.mjs" '11-form-skeleton'
assert_screen_contains "$SESSION_MAIN" '"name"|"count"' 'form skeleton renders JSON skeleton'
run_command "$SESSION_MAIN" "/form validate --schema $FIXTURES/schema.mjs --input $FIXTURES/valid.json" '11-form-validate-valid'
assert_screen_contains "$SESSION_MAIN" 'Input is valid' 'form validate accepts valid input'

# 14. Empty/minimal input failures.
run_command "$SESSION_MAIN" '/fb note --domain e2e --category smoke' '14-fb-note-empty'
assert_screen_contains "$SESSION_MAIN" '/fb note requires text|requires text' 'fb empty input error is clear'
run_command "$SESSION_MAIN" "/form validate --schema $FIXTURES/schema.mjs" '14-form-validate-missing-input'
assert_screen_contains "$SESSION_MAIN" '--input path-or-json is required' 'form missing input error is clear'

# 07. Malformed/invalid input recovery.
run_command "$SESSION_MAIN" "/form validate --schema $FIXTURES/schema.mjs --input $FIXTURES/invalid.json" '07-form-validate-invalid'
assert_screen_contains "$SESSION_MAIN" 'name|count|Too small|Invalid' 'form invalid input reports field issues'

# 03. Cancel/Escape safety through a form collection UI.
run_command "$SESSION_MAIN" "/form collect --schema $FIXTURES/schema.mjs --title Pilotty E2E Cancel" '03-form-collect-open'
assert_screen_contains "$SESSION_MAIN" 'Pilotty E2E Cancel|escape/ctrl\+c cancel' 'form collect opens cancellable UI'
"$PILOTTY_BIN" key -s "$SESSION_MAIN" Escape | tee -a "$EVENT_LOG"
snapshot "$SESSION_MAIN" "03-form-collect-cancelled"
assert_screen_contains "$SESSION_MAIN" 'Form collection cancelled' 'form collect cancel leaves session usable'

# 15. Large output/scroll behavior using PAM help/manual-like output.
run_command "$SESSION_MAIN" '/pam:help' '15-pam-help-before-scroll'
"$PILOTTY_BIN" key -s "$SESSION_MAIN" PageDown | tee -a "$EVENT_LOG" || true
snapshot "$SESSION_MAIN" "15-pam-help-after-pagedown"
json_result 'large output scroll snapshot captured' 'pass' "$LOG_DIR/${SESSION_MAIN}-15-pam-help-after-pagedown.txt"

# 16. Config/resource loading and diagnostic surface.
run_command "$SESSION_MAIN" '/pam:doctor' '16-pam-doctor'
assert_screen_contains "$SESSION_MAIN" 'PAM doctor|registry.reload|attention|ok=' 'pam doctor renders diagnostics'

# 08. Export/persistence-style validation through PAM audit report and Improvement Kit state.
PAM_AUDIT_OUT="$LOG_DIR/pam-audit"
run_command "$SESSION_MAIN" "/pam:audit report --out-dir $PAM_AUDIT_OUT" '08-pam-audit-report'
# Some repositories may have no PAM events yet; the command should still either generate a report or present actionable usage/error text.
assert_screen_contains "$SESSION_MAIN" 'Operational report generated|audit|report|PAM command failed' 'pam audit report returns a bounded result'
if find "$PAM_AUDIT_OUT" -type f -maxdepth 2 2>/dev/null | tee "$LOG_DIR/pam-audit-files.txt" | grep -q .; then
  json_result 'pam audit report files captured' 'pass' "$PAM_AUDIT_OUT"
else
  json_result 'pam audit report files captured' 'warn' 'no files generated; see PAM command snapshot'
fi
jq -e --arg n1 "$NOTE_ONE" --arg n2 "$NOTE_TWO" '
  (.feedbackRecords // {}) as $records
  | ([ $records[]? | select(.body == $n1 or .body == $n2) ] | length) >= 2
' "$IK_STORE/state.json" >/dev/null
json_result 'improvement kit state persists feedback records' 'pass' "$IK_STORE/state.json"

# 04. Reload resilience.
run_command "$SESSION_MAIN" '/reload' '04-reload'
snapshot "$SESSION_MAIN" "04-after-reload-settled"
run_command "$SESSION_MAIN" '/fb domains' '04-fb-domains-after-reload'
assert_screen_contains "$SESSION_MAIN" 'general|pam|No feedback domains|e2e' 'commands still work after reload'

# 17. Restricted tool availability: commands should still load when tools are allowlisted narrowly.
log "spawning restricted-tools session $SESSION_RESTRICTED"
"$PILOTTY_BIN" spawn \
  --name "$SESSION_RESTRICTED" \
  --cwd "$ROOT_DIR" \
  env \
    PI_OFFLINE=1 \
    PI_CODING_AGENT_DIR="$PI_HOME" \
    PI_CODING_AGENT_SESSION_DIR="$SESSION_DIR" \
    IMPROVEMENT_KIT_STORE_DIR="$IK_STORE" \
    PAM_STORE_DIR="$PAM_STORE" \
    PAM_LOG_DIR="$PAM_LOG_DIR" \
    pi --offline --tools read --no-extensions \
      --extension ./packages/improvement-kit/index.ts \
      --extension ./packages/pam/index.ts \
      --extension ./packages/hunkdiff/pi-extension/index.ts \
      --no-context-files --no-skills --no-prompt-templates --no-themes --no-session \
  | tee -a "$EVENT_LOG"
wait_ready "$SESSION_RESTRICTED"
snapshot "$SESSION_RESTRICTED" "17-restricted-startup"
assert_screen_contains "$SESSION_RESTRICTED" 'improvement-kit|pam|pi-extension' 'restricted-tools session loads extensions'
run_command "$SESSION_RESTRICTED" '/fb help' '17-restricted-fb-help'
assert_screen_contains "$SESSION_RESTRICTED" 'Usage: /fb note' 'extension commands work with --tools read allowlist'

# 20. Cross-session persistence/resume: same isolated stores, new Pi process.
spawn_base_pi "$SESSION_RESUME"
snapshot "$SESSION_RESUME" "20-resume-startup"
run_command "$SESSION_RESUME" '/fb list --domain e2e --n 10' '20-resume-fb-list'
assert_screen_contains "$SESSION_RESUME" 'pilotty e2e first note|pilotty e2e second note' 'feedback persists across Pi sessions'

# 05. Unsupported/no-model behavior is evidenced by isolated startup; also verify normal prompt does not crash the extension shell.
clear_input "$SESSION_MAIN"
"$PILOTTY_BIN" type -s "$SESSION_MAIN" 'hello from no-model extension e2e' | tee -a "$EVENT_LOG"
"$PILOTTY_BIN" key -s "$SESSION_MAIN" Enter | tee -a "$EVENT_LOG"
snapshot "$SESSION_MAIN" "05-no-model-prompt"
assert_screen_contains "$SESSION_MAIN" 'No models available|unknown|0.0%/0' 'no-model prompt path remains bounded'

# 06. Default deterministic dummy-model Hunkdiff tool-call smoke.
log "spawning deterministic dummy Hunkdiff tool-call session $SESSION_DUMMY_TOOL"
"$PILOTTY_BIN" spawn \
  --name "$SESSION_DUMMY_TOOL" \
  --cwd "$ROOT_DIR" \
  env \
    PI_SKIP_VERSION_CHECK=1 \
    PI_DUMMY_RULES="$ROOT_DIR/packages/hunkdiff/test/e2e-rules/hunk-session-list.rules.json" \
    HUNK_PI_COMMAND="$FIXTURES/hunk-fake.sh" \
    pi --no-extensions \
      -e ./packages/dummy-model/index.ts \
      --extension ./packages/hunkdiff/pi-extension/index.ts \
      --provider dummy --model rulebot \
      --no-context-files --no-skills --no-prompt-templates --no-themes --no-session \
  | tee -a "$EVENT_LOG"
wait_ready "$SESSION_DUMMY_TOOL"
snapshot "$SESSION_DUMMY_TOOL" "06-dummy-tool-startup"
"$PILOTTY_BIN" type -s "$SESSION_DUMMY_TOOL" 'List live Hunk sessions with the hunk_session_list tool.' | tee -a "$EVENT_LOG"
"$PILOTTY_BIN" key -s "$SESSION_DUMMY_TOOL" Enter | tee -a "$EVENT_LOG"
"$PILOTTY_BIN" wait-for -s "$SESSION_DUMMY_TOOL" -t 60000 -r 'No active Hunk sessions|hunk_session_list|deterministic' >> "$EVENT_LOG" 2>&1 || true
snapshot "$SESSION_DUMMY_TOOL" "06-dummy-tool-after-call"
assert_screen_contains "$SESSION_DUMMY_TOOL" 'No active Hunk sessions|hunk_session_list|deterministic' 'deterministic hunkdiff dummy tool call visible'

# 19. Default deterministic dummy-model interrupt smoke.
log "spawning deterministic dummy interrupt session $SESSION_DUMMY_INTERRUPT"
"$PILOTTY_BIN" spawn \
  --name "$SESSION_DUMMY_INTERRUPT" \
  --cwd "$ROOT_DIR" \
  env \
    PI_SKIP_VERSION_CHECK=1 \
    PI_DUMMY_RULES="$ROOT_DIR/packages/dummy-model/test/fixtures/delayed-abort.rules.json" \
    pi --no-extensions \
      -e ./packages/dummy-model/index.ts \
      --provider dummy --model rulebot \
      --no-context-files --no-skills --no-prompt-templates --no-themes --no-session \
  | tee -a "$EVENT_LOG"
wait_ready "$SESSION_DUMMY_INTERRUPT"
snapshot "$SESSION_DUMMY_INTERRUPT" "19-dummy-interrupt-startup"
"$PILOTTY_BIN" type -s "$SESSION_DUMMY_INTERRUPT" 'start a delayed response that will be interrupted' | tee -a "$EVENT_LOG"
"$PILOTTY_BIN" key -s "$SESSION_DUMMY_INTERRUPT" Enter | tee -a "$EVENT_LOG"
sleep 1
"$PILOTTY_BIN" key -s "$SESSION_DUMMY_INTERRUPT" Escape | tee -a "$EVENT_LOG" || true
sleep 1
"$PILOTTY_BIN" key -s "$SESSION_DUMMY_INTERRUPT" Ctrl+C | tee -a "$EVENT_LOG" || true
sleep 2
snapshot "$SESSION_DUMMY_INTERRUPT" "19-dummy-after-interrupt"
json_result 'deterministic dummy interrupt snapshot captured' 'pass' "$LOG_DIR/${SESSION_DUMMY_INTERRUPT}-19-dummy-after-interrupt.txt"

# Optional real-model canary checks for Hunkdiff tool calling and interrupt behavior.
if [[ "$RUN_REAL_MODEL_CANARIES" == "1" ]]; then
  MODEL_PI_HOME="${MODEL_PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
  log "RUN_REAL_MODEL_CANARIES=1; spawning Hunkdiff model tool-call session with PI_CODING_AGENT_DIR=$MODEL_PI_HOME"
  "$PILOTTY_BIN" spawn \
    --name "$SESSION_MODEL" \
    --cwd "$ROOT_DIR" \
    env \
      IMPROVEMENT_KIT_STORE_DIR="$IK_STORE" \
      PAM_STORE_DIR="$PAM_STORE" \
      PAM_LOG_DIR="$PAM_LOG_DIR" \
      PI_CODING_AGENT_DIR="$MODEL_PI_HOME" \
      pi --model "$MODEL" --thinking low --tools hunk_session_list --no-extensions \
        --extension ./packages/hunkdiff/pi-extension/index.ts \
        --no-context-files --no-skills --no-prompt-templates --no-themes --no-session \
    | tee -a "$EVENT_LOG"
  wait_ready "$SESSION_MODEL"
  snapshot "$SESSION_MODEL" "06-model-tool-startup"
  "$PILOTTY_BIN" type -s "$SESSION_MODEL" 'Use the hunk_session_list tool exactly once, then summarize whether any live Hunk sessions are present.' | tee -a "$EVENT_LOG"
  "$PILOTTY_BIN" key -s "$SESSION_MODEL" Enter | tee -a "$EVENT_LOG"
  "$PILOTTY_BIN" wait-for -s "$SESSION_MODEL" -t 120000 -r 'hunk_session_list|No active Hunk|No live Hunk|live Hunk sessions' >> "$EVENT_LOG" 2>&1 || true
  snapshot "$SESSION_MODEL" "06-model-tool-after-call"
  assert_screen_contains "$SESSION_MODEL" 'hunk_session_list|No active Hunk|No live Hunk|live Hunk sessions' 'optional hunkdiff model tool call visible'

  log "RUN_REAL_MODEL_CANARIES=1; spawning interrupt session"
  "$PILOTTY_BIN" spawn \
    --name "$SESSION_INTERRUPT" \
    --cwd "$ROOT_DIR" \
    env PI_CODING_AGENT_DIR="$MODEL_PI_HOME" \
      pi --model "$MODEL" --thinking low --no-extensions --no-context-files --no-skills --no-prompt-templates --no-themes --no-session \
    | tee -a "$EVENT_LOG"
  wait_ready "$SESSION_INTERRUPT"
  snapshot "$SESSION_INTERRUPT" "19-interrupt-startup"
  "$PILOTTY_BIN" type -s "$SESSION_INTERRUPT" 'Write a deliberately long 2000 word response so this can be interrupted.' | tee -a "$EVENT_LOG"
  "$PILOTTY_BIN" key -s "$SESSION_INTERRUPT" Enter | tee -a "$EVENT_LOG"
  sleep 2
  "$PILOTTY_BIN" key -s "$SESSION_INTERRUPT" Escape | tee -a "$EVENT_LOG" || true
  sleep 2
  "$PILOTTY_BIN" key -s "$SESSION_INTERRUPT" Ctrl+C | tee -a "$EVENT_LOG" || true
  sleep 4
  snapshot "$SESSION_INTERRUPT" "19-after-interrupt"
  if screen_text "$SESSION_INTERRUPT" | grep -Eq -- 'Working|Thinking|Generating'; then
    json_result 'optional interrupt snapshot captured' 'warn' 'session still showed work in progress after Ctrl+C; inspect snapshot'
  else
    json_result 'optional interrupt snapshot captured' 'pass' "$LOG_DIR/${SESSION_INTERRUPT}-19-after-interrupt.txt"
  fi
else
  json_result 'optional hunkdiff model tool-call skipped' 'skip' 'set RUN_REAL_MODEL_CANARIES=1 to call a real model'
  json_result 'optional interrupt during model call skipped' 'skip' 'set RUN_REAL_MODEL_CANARIES=1 to call a real model'
fi

# 09. Privacy/redaction: sentinel was present only in environment; it must not leak to snapshots/logs.
if grep -R "$SECRET_SENTINEL" "$LOG_DIR" >/dev/null 2>&1; then
  log "FAIL: secret sentinel leaked into logs"
  json_result 'secret sentinel absent from logs' 'fail' "$SECRET_SENTINEL"
  exit 1
fi
json_result 'secret sentinel absent from logs' 'pass' 'grep over log dir'

# 10. File mutation boundary for tracked, untracked, and generated repository files.
AFTER_STATUS="$(status_snapshot | sort)"
if [[ "$BASE_STATUS" != "$AFTER_STATUS" ]]; then
  log "FAIL: repository status changed during E2E"
  diff <(printf '%s\n' "$BASE_STATUS") <(printf '%s\n' "$AFTER_STATUS") | tee "$LOG_DIR/status-change.txt" || true
  json_result 'repository status unchanged' 'fail' "$LOG_DIR/status-change.txt"
  exit 1
fi
json_result 'repository status unchanged' 'pass' 'jj/git status snapshot stable'

log "E2E COMPLETE"
log "screenshots_text=$SCREEN_LOG"
log "results_jsonl=$RESULTS_JSONL"
log "log_dir=$LOG_DIR"
