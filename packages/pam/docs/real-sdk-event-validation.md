# Real SDK event-shape validation runbook

This validation intentionally requires operator approval because it creates/resumes a normal Pi session and may invoke a real model.

## Purpose

Validate that PAM's SDK event normalization covers actual `AgentSession.subscribe(...)` events, not only `PAM_FAKE_SDK_DISPATCH=1` fixtures.

## Preconditions

- Operator explicitly approves a real SDK/model call.
- Dependencies installed: `cd ~/.pi/agent/extensions/pam && bun install`.
- Use a temporary store unless validating the live mesh: `PAM_STORE_DIR=$(mktemp -d)/pam`.
- Choose a harmless prompt, for example: `Reply with exactly: PAM_REAL_SDK_EVENT_SMOKE`.

## Command

```bash
cd ~/.pi/agent/extensions/pam
PAM_STORE_DIR=$(mktemp -d)/pam \
  bun src/cli.ts run-agent \
  --agent worker \
  --task 'Reply with exactly: PAM_REAL_SDK_EVENT_SMOKE' \
  --timeout-ms 120000 \
  --json
```

## Expected evidence

Inspect the returned report path and store state. The result should include:

- `backend: "sdk"`
- `status: "succeeded"` or a clear SDK/model failure
- an `invocationId` when routed through service wrappers
- a normal Pi `session.sessionId` and preferably `session.sessionPath`
- `finalResponse` containing the smoke marker, if SDK text deltas are emitted
- `activities[]` entries with normalized event types
- `usage` if the SDK/provider emits token usage events

## Follow-up if event shapes differ

Update `normalizeSdkEvent()` and `extractUsage()` in `src/sdkDispatch.ts`. Add a redacted fixture or synthetic unit test for any newly discovered event shape. Do not paste raw session contents into docs; record only bounded/redacted metadata and event type/key summaries.

## Safety notes

- Do not use production project cwd unless required.
- Do not include secrets or proprietary source in the prompt.
- Remove temporary stores after extracting metadata.
