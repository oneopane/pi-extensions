# RFC: PAM worklist recursion primitives

Status: **proposed design, implementation-ready**  
Chosen slug: `pam-worklist-recursion-primitives`  
Scope: PAM standard-behavior/SDK design. This package contains documentation only; no source or test implementation is included.

## Executive summary

PAM should factor today’s RLM workspace behavior into an explicit durable **frontier/work-item lifecycle primitive**, a generic typed `pamWorklist(...)` combinator that composes that primitive with a loop driver, and an RLM-specific profile.

The important correction is that `pamWorklist(...)` should not hide the frontier solely inside `pamLoop` state or observation metadata. The durable frontier should be explicit in the kernel event model: work items are enqueued, started/claimed, completed, failed, or skipped as first-class durable lifecycle events. `pamLoop(...)` / `flow.loop(...)` remains the safe repeated-turn driver.

Recommended abstraction tower:

```text
Kernel durable primitives
  ProgramRun, NodeRun, budget, checkpoint, observation,
  context handle, session binding, runtime control,
  durable worklist/frontier item lifecycle

Flow runtime primitives
  call, spawn, await, send,
  chain, parallel, loop,
  checkpoint, observe,
  pause, resume, cancel,
  thread, forkFrom

Typed combinators
  pamLoop        = durable typed reducer loop
  pamWorklist    = durable frontier primitive + loop driver + typed scheduler

Profiles
  Ralph loop     = pamLoop profile for linear autonomous iteration
  RLM workspace  = pamWorklist profile for decomposition/frontier iteration
```

This gives the intended symmetry:

```text
Ralph : pamLoop     :: linear autonomous iteration
RLM   : pamWorklist :: recursive/decomposition/frontier iteration
```

## High-level recommendation

1. Add an explicit kernel/runtime durable worklist frontier primitive, likely `DurableWorklistService`, backed by `pam.worklist.*` lifecycle events and event-sourced projections.
2. Add `packages/pam/src/std/pamWorklist.ts` as the generic typed worklist combinator.
3. Implement `pamWorklist(...)` as composition: durable frontier primitive + `pamLoop(...)` / `flow.loop(...)` turn driver + typed map/run/expand/reduce callbacks.
4. Export `pamWorklist`, `projectPamWorklist`, and their public types through `packages/pam/src/std/index.ts` and `packages/pam/src/sdk/index.ts`.
5. Rebuild worklist projections primarily from explicit `pam.worklist.*` events, with `metadata.pamWorklist` used for enrichment/profile compatibility rather than as the sole source of truth.
6. Refactor `runRlmWorkspace(...)` into an RLM profile over `pamWorklist(...)`, preserving its public API and projection compatibility by dual-emitting RLM metadata (`metadata.rlmWorkspace`) during migration.
7. Defer `flow.worklist(...)` and Flow IR `worklist` until the explicit primitive and typed combinator semantics are stable.

## Document map

- [`01-context-and-existing-system.md`](./01-context-and-existing-system.md) — current architecture, constraints, evidence, and how `pamLoop`, Ralph, RLM, FlowRuntime, Flow IR, and kernel primitives relate.
- [`02-proposed-architecture.md`](./02-proposed-architecture.md) — proposed worklist/frontier architecture, candidate APIs, diagrams, alternatives, and final abstraction tower.
- [`03-file-level-change-plan.md`](./03-file-level-change-plan.md) — file inventory and expected implementation changes by file, symbol, interface, and test.
- [`04-implementation-plan.md`](./04-implementation-plan.md) — atomic implementation steps for future coding agents.
- [`05-testing-rollout-and-risks.md`](./05-testing-rollout-and-risks.md) — testing strategy, rollout/migration, projection validation, compatibility, rollback, and risks.
- [`evidence.md`](./evidence.md) — claim/evidence table with exact paths and confidence.
- [`open-questions.md`](./open-questions.md) — blocking and non-blocking questions with proposed resolutions.
- [`decision-log.md`](./decision-log.md) — confirmed decisions, rejected alternatives, and rationale.

## Implementation acceptance criteria

An implementation satisfies this RFC when:

- A durable worklist/frontier lifecycle primitive exists and emits explicit `pam.worklist.*` events for item enqueue/start/complete/fail/skip transitions.
- `pamWorklist(...)` is exported from the PAM SDK and implemented as composition of that primitive with `pamLoop(...)` / `flow.loop(...)` as the repeated-turn driver.
- Work items can enqueue child work items, and the future frontier changes durably based on item results.
- Worklist state/topology is projected from explicit durable worklist events, not stored as a mutable tree source of truth and not inferred only from observations.
- Generic lifecycle payloads/metadata include `worklistId`, `itemId`, `parentItemId`, `depth`, `ordinal`, `status`, `nodeRunId`, and optional `contextHandleId`, `sessionBindingId`, and `childItemIds`.
- `runRlmWorkspace(...)` remains source-compatible while becoming an RLM profile over `pamWorklist(...)`.
- Existing RLM semantics are preserved: root/child item IDs, parent IDs, depth/fanout/call limits, per-item context handles, fresh child session bindings, observations, durable budgets, and projections.
- Phase 1 does **not** add `flow.recursive(...)`, does **not** require Flow IR changes, and does **not** store a mutable tree as canonical state.
