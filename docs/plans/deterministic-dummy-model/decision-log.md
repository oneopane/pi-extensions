# Decision Log

## Confirmed decisions

### D1 — Build extension/package first

Decision: Start with a Pi extension/package that registers a custom provider/model.

Rationale: Pi’s documented extension API supports `pi.registerProvider` and `streamSimple`. This aligns with Pi’s extension-first philosophy and avoids premature core changes.

### D2 — Use provider boundary, not input interception

Decision: The dummy model should operate as a provider via `streamSimple`.

Rationale: Provider-level integration exercises the normal agent loop, model selection, streaming events, tool calls, tool results, sessions, and automation modes. Input interception can bypass the agent/provider loop.

### D3 — Register `dummy/rulebot` style provider/model

Decision: Use a clear provider/model pair such as `dummy/rulebot`.

Rationale: Tests can select it with ordinary Pi model options and event streams will show a recognizable provider/model.

### D4 — Keep rules deterministic and fixture-friendly

Decision: Prefer JSON fixtures with first-match deterministic behavior, stable tool-call ids, zero default usage, and explicit chunks/delays.

Rationale: Automated tests need repeatable outputs and simple diffs.

### D5 — Treat SDK as companion, not replacement

Decision: Use SDK tests for fast coverage but keep JSON/RPC and TUI/interactive tests in scope.

Rationale: SDK tests do not fully test real CLI/TUI behavior, while JSON/RPC and pilotty-style terminal tests exercise more of Pi as users run it.

## Rejected alternatives

### R1 — `models.json` plus local fake OpenAI-compatible server as primary path

Rejected because it adds process orchestration and protocol emulation. It remains useful for black-box provider compatibility tests.

### R2 — SDK-only harness

Rejected because it cannot fully verify interactive/TUI behavior. It remains useful for fast, typed integration tests.

### R3 — Input/event interception as primary dummy model

Rejected because it bypasses or distorts normal provider-driven model behavior. It remains useful for narrow command-level stubs.

### R4 — Immediate Pi core PR

Rejected because the rule DSL and ergonomics are not proven. A later narrow core PR may be appropriate for docs, CLI ergonomics, or stable provider-test contracts.

## Deferred decisions

### F1 — Exact rule schema beyond MVP

Partially resolved for MVP: v1 JSON rules now support first-match predicates (`callIndex`, message count, last user/assistant/tool result checks) and response actions (`text`, `thinking`, `toolCall`, `error`, `delayMs`). Further DSL expansion remains deferred until more extension test cases require it.

### F2 — Whether to support TypeScript fixture functions

Deferred until JSON fixtures prove insufficient.

### F3 — Whether to auto-load the package from this repository root

Default recommendation is no; final decision belongs to implementation PR.

### F4 — Scope of possible Pi core PR

Deferred until extension-first implementation provides evidence of friction or duplicated setup.

## Implementation evidence updates

### E1 — Multi-turn fixtures should guard against re-match

Decision: Document and use `callIndex` in multi-turn fixtures.

Rationale: SDK integration showed a first user-matching rule can match again after tool results unless constrained. Keeping first-match semantics is simple and deterministic, but fixture authors need a stable turn/call predicate for tool loops.

### E2 — CLI smoke tests are opt-in

Decision: JSON/RPC CLI smoke tests are gated behind `PI_DUMMY_MODEL_CLI_SMOKE=1` and root script `test:dummy-model:cli`.

Rationale: default package tests should not require a globally installed `pi` binary; explicit smoke runs provide real process coverage.

### E3 — Pilotty smoke is a script, not default test

Decision: Add `scripts/dummy-model-pilotty-smoke.sh` as an explicit verification script.

Rationale: TUI automation is valuable but more environment-sensitive. The script verified the real interactive TUI path while keeping default CI fast and stable.
