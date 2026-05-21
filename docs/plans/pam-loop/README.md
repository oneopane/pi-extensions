# RFC: Generic `pamLoop` for PAM

Status: **proposed design, implementation-ready**  
Chosen slug: `pam-loop`  
Scope: PAM SDK/standard-behavior design only; no implementation in this package.

## Executive summary

PAM should add a generic `pamLoop` abstraction built directly on the existing `FlowRuntime.loop(...)` primitive in `packages/pam/src/flow.ts`. `pamLoop` should become the preferred loop abstraction for durable iterative orchestration. Ralph-style incremental task execution should be represented as a compatibility/profile layer over `pamLoop`, not as a separate core primitive.

Recommended direction:

1. Add a public SDK helper, `pamLoop(...)`, implemented as trusted TypeScript over `flow.loop(...)`.
2. Keep `flow.loop(...)` as the low-level durable loop primitive, but extend it narrowly so higher-level loop helpers can access iteration `nodeRunId`s, record typed checkpoints/observations, and bind to program execution cleanly.
3. Add a small program-bound flow integration so trusted programs can use `ctx.flow` and `pamLoop(...)` while preserving a single durable `ProgramRun`/`NodeRun` projection.
4. Migrate `std.ralph.loop` and `runRalphLikeLoop(...)` into a Ralph profile/compatibility wrapper over `pamLoop` after the generic core has test coverage.
5. Do **not** add a new runtime subsystem, scheduler, or Ralph clone.

Conceptual model:

```text
input
  -> initial typed state
  -> next typed work item
  -> map to typed program input
  -> run typed agent/program/flow
  -> typed program output
  -> explicit reducer
  -> new typed state
  -> repeat until done/exhausted/failed/cancelled/paused
```

## Document map

- [`01-context-and-existing-system.md`](./01-context-and-existing-system.md) — current PAM architecture, constraints, and evidence.
- [`02-proposed-architecture.md`](./02-proposed-architecture.md) — proposed `pamLoop` API, execution model, diagrams, and alternatives.
- [`03-file-level-change-plan.md`](./03-file-level-change-plan.md) — file inventory and expected edits for implementation agents.
- [`04-implementation-plan.md`](./04-implementation-plan.md) — atomic, dependency-aware implementation sequence.
- [`05-testing-rollout-and-risks.md`](./05-testing-rollout-and-risks.md) — testing, rollout, migration, observability, rollback, and risks.
- [`evidence.md`](./evidence.md) — supporting code/doc evidence with exact paths and symbols.
- [`open-questions.md`](./open-questions.md) — blocking and non-blocking questions.
- [`decision-log.md`](./decision-log.md) — confirmed decisions, rejected alternatives, and rationale.

## High-level acceptance criteria

An implementation satisfies this RFC when:

- `pamLoop(...)` is exported from the PAM SDK and implemented by delegating its iteration execution to `FlowRuntime.loop(...)`.
- `pamLoop(...)` supports typed loop input, state, work items, program inputs, program outputs, and final output through TypeScript generics plus optional existing `TypedSchema` runtime validation.
- A reducer is required and is the only core state-transition mechanism.
- Agent/program/flow execution happens through existing PAM flow/program primitives, not a new scheduler.
- `std.ralph.loop` is a profile/compatibility layer over `pamLoop`, and Ralph-specific behavior is no longer the preferred core loop API.
- Durable `ProgramRun`, `NodeRun`, loop events, observations, checkpoints, budgets, and projections remain inspectable through existing `/pam inspect`, `/pam topology`, and `/pam timeline` paths.
