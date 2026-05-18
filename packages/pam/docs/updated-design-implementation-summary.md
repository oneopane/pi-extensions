# PAM updated design implementation summary

This document summarizes the implementation of `pam_update_design.md` in `agent/extensions/pam`.

## Implemented

- Global canonical store defaults to `~/.pi/agent/pam` via `DEFAULT_STORE_DIR`.
- `PAM_STORE_DIR` and CLI `--store` remain explicit test/migration overrides.
- New agents store PAM metadata globally but do not create PAM-private Pi session files.
- SDK dispatch opens existing normal Pi sessions with `SessionManager.open(sessionPath)` or creates normal sessions with `SessionManager.create(cwd)`.
- Durable agent metadata is mirrored under `agents/<agentId>/agent.json` with inbox/outbox JSONL files.
- `AgentSessionRef`, `AgentInvocation`, `AgentMessage`, and `WorkflowGateDecision` state are represented in types/state.
- `pam_call_agent` is the durable direct-response call primitive.
- `pam_run_agent`, `pam_run_parallel`, `pam_chain_agents`, and `pam_validate_work` wrap `pam_call_agent` semantics.
- Durable message services/tools support send/read/ack lifecycle.
- Workflow gate decisions are recorded as state and `pam.gate.decision` events.
- Reports/live projections include call edges, message edges, session refs, and gate decisions.
- Dispatch is SDK-only; PAM does not provide a shell dispatch backend.
- `target=fork` and `queuePolicy=enqueue` are schema/docs/service-guarded deferrals.
- Real SDK event validation is prepared but requires explicit operator approval.

## Verification

Safe verification bundle used during implementation:

```bash
cd ~/.pi/agent/extensions/pam
bun install
bun --check index.ts src/cli.ts src/store.ts src/types.ts src/piAdapter.ts src/sdkDispatch.ts \
  src/selftest.ts src/selftest-main.ts src/realSdkEventSmoke.ts src/services/*.ts src/reports.ts src/policy.ts
bun run selftest
bun test test/session-search.test.ts
bun src/cli.ts schema validate --artifact test/fixtures/orchestration-valid.json --definition orchestration --json
bun src/cli.ts schema validate --artifact test/fixtures/orchestration-invalid.json --definition orchestration --json
```

Real SDK validation is guarded:

```bash
PAM_REAL_SDK_EVENT_SMOKE=1 bun run smoke:real-sdk-events
```

Run it only after operator approval because it may create/resume a normal Pi session and call a real model.

## Deferred pending explicit approval/design

- Real SDK event-shape validation and any resulting `normalizeSdkEvent()` refinements.
- `pam_call_agent target=fork` using `AgentSessionRuntime` fork entry IDs.
- Any true delayed queue executor for `queuePolicy=enqueue`; use `pam_send_message` for async communication for now.
