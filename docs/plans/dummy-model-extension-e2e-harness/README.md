# RFC: Dummy Model Extension E2E Harness

Status: Draft RFC / implementation-ready design  
Date: 2026-05-20  
Repository root verified as: `/Users/oneopane/Documents/code/pi-extensions`  
Selected slug: `dummy-model-extension-e2e-harness`

## Executive summary

Use `packages/dummy-model/` as the default deterministic model path for Pi extension E2E automation. The dummy package already registers a real Pi provider/model pair (`dummy/rulebot`, API `dummy-rule-stream`) through `pi.registerProvider(..., { streamSimple })`, so tests can exercise Pi's normal provider, agent, tool, session, JSON/RPC, SDK, and TUI paths without calling external LLM APIs.

The recommended default loop is:

1. Keep `packages/dummy-model/` explicit-load only.
2. Use dummy-model for most extension E2E tests: SDK integration, JSON/RPC CLI event assertions, tool-call loops, cancellation/abort tests, extension command tests, and small Pilotty/Pi TUI smokes.
3. Keep real models only for opt-in provider-specific canaries, especially Prompt Workbench Codex structured-output payload/tool-choice behavior, real provider abort behavior, and model-specific quirks.
4. Prefer SDK and JSON/RPC tests for detailed assertions; keep Pilotty tests minimal, stable, and screenshot-oriented.

## Output directory and collision decision

`docs/plans/` exists. The requested target directory did not exist, so this RFC creates:

```text
docs/plans/dummy-model-extension-e2e-harness/
```

The existing related package design, `docs/plans/deterministic-dummy-model/`, remains the canonical plan/history for implementing the dummy provider itself. This RFC is a follow-on harness integration design for extension E2E automation, so a new directory is clearer than appending to the package implementation plan.

## Navigation

- [01-context-and-existing-system.md](01-context-and-existing-system.md) — verified current architecture, flows, constraints, and code evidence.
- [02-proposed-architecture.md](02-proposed-architecture.md) — proposed harness architecture, fixture strategy, alternatives, and canary boundaries.
- [03-file-level-change-plan.md](03-file-level-change-plan.md) — relevant file inventory and future implementation changes by area.
- [04-implementation-plan.md](04-implementation-plan.md) — atomic implementation steps suitable for coding agents.
- [05-testing-rollout-and-risks.md](05-testing-rollout-and-risks.md) — test strategy, rollout, migration, observability, rollback, and risks.
- [evidence.md](evidence.md) — commands run, exact file/symbol references, and verification results.
- [open-questions.md](open-questions.md) — blocking and non-blocking unresolved questions.
- [decision-log.md](decision-log.md) — accepted decisions, rationale, rejected alternatives, and follow-up decisions.

## High-level recommendation

Make dummy-model the default model for extension automation by adding shared invocation helpers, fixture conventions, and deterministic test scripts around this command shape:

```bash
PI_DUMMY_RULES=<fixture>.rules.json \
pi --no-extensions \
  -e ./packages/dummy-model/index.ts \
  --extension ./packages/<extension>/index.ts \
  --provider dummy --model rulebot \
  --no-session
```

Keep root `pi.extensions` unchanged unless a future decision explicitly chooses convenience over isolation. Current evidence shows the root manifest wires production/user-facing extensions but does not auto-load `packages/dummy-model/`.

## Acceptance criteria summary

- Default extension E2E model-dependent tests run with no external API key, no network dependency, and deterministic outputs.
- Dummy-driven tests exercise at least one tool-call loop and one abort/cancellation path through Pi's real agent/provider/tool flow.
- JSON/RPC tests assert semantic event streams; Pilotty tests capture minimal terminal smoke evidence.
- Real model canaries are opt-in, named clearly, and limited to provider-specific behavior that dummy-model cannot prove.
- No non-documentation files are changed by this RFC session.
