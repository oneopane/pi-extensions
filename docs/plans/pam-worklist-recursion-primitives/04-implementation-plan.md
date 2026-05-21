# 04 — Atomic implementation plan

This plan is optimized for autonomous or semi-autonomous coding agents. Each step should be independently reviewable and testable.

## Preconditions

Before implementation starts:

1. Read root `AGENTS.md`.
2. Read `packages/pam/AGENTS.md`.
3. Read root `TESTING.md` before changing tests.
4. Re-read the files listed in [`03-file-level-change-plan.md`](./03-file-level-change-plan.md) for current code drift.
5. Confirm no newer design supersedes this RFC.

## Phase 0 — RFC/documentation only

Status: this phase is the current session.

Deliverables:

- `docs/plans/pam-worklist-recursion-primitives/README.md`
- `01-context-and-existing-system.md`
- `02-proposed-architecture.md`
- `03-file-level-change-plan.md`
- `04-implementation-plan.md`
- `05-testing-rollout-and-risks.md`
- `evidence.md`
- `open-questions.md`
- `decision-log.md`

No source code or tests should be modified in phase 0.

## Phase 1 — Explicit durable frontier primitive

### Step 1.1 — Add `DurableWorklistService`

Files:

- Add `packages/pam/src/kernel/runtime/worklist.ts`.
- Update `packages/pam/src/kernel/runtime/index.ts`.

Implement:

- event payload/input types for `pam.worklist.created`, `pam.worklist.item_enqueued`, `pam.worklist.item_started`, `pam.worklist.item_completed`, `pam.worklist.item_failed`, and `pam.worklist.item_skipped`;
- `DurableWorklistService` methods to append those events;
- small payload helpers that normalize IDs, refs, metadata, payload JSON, and timestamps.

Tests:

- Create `packages/pam/test/worklist.test.ts` with service-level tests using `InMemoryPamExecutionLog`.

Acceptance criteria:

- The service is role-neutral and has no imports from `src/std/**` or RLM.
- Worklist lifecycle is explicit in the event log.
- `bun test test/worklist.test.ts` passes locally from `packages/pam`.

### Step 1.2 — Add kernel worklist projection types and projector support

Files:

- `packages/pam/src/kernel/runtime/types.ts`;
- `packages/pam/src/kernel/runtime/projectors.ts`.

Implement:

- `WorklistProjection` and `WorklistItemProjection`;
- `DurableExecutionIndex` maps for worklists and worklist items;
- projector handling for `pam.worklist.*` events;
- object refs/timelines for `worklist:<id>` and `worklistItem:<worklistId>:<itemId>`.

Tests:

- Assert `buildDurableExecutionIndex(...)` reconstructs pending/running/completed/failed/skipped items from only `pam.worklist.*` events.

Acceptance criteria:

- The durable frontier can be rebuilt without observation metadata or in-memory scheduler state.
- No mutable tree storage is introduced.

## Phase 2 — Generic `pamWorklist(...)` combinator

### Step 2.1 — Add pure typed worklist helpers

Files:

- Add `packages/pam/src/std/pamWorklist.ts`.

Implement:

- status types;
- seed/item/metadata/result/projection types;
- pure helper functions for JSON snapshot, seed normalization, item ID allocation, child ordinal allocation, FIFO selection, status ranking, and metadata construction.

Tests:

- Add pure helper tests to `packages/pam/test/worklist.test.ts`.

Acceptance criteria:

- Helpers have no RLM imports.
- Helper tests pass.

### Step 2.2 — Implement sequential `pamWorklist(...)` as primitive + `pamLoop(...)`

Files:

- `packages/pam/src/std/pamWorklist.ts`.

Implement:

- internal scheduler cache/accumulator state;
- creation of a durable worklist;
- seed item enqueue events;
- `pamLoop(...)` lowering:
  - `next` selects one pending item from the durable frontier view;
  - `run` records `item_started`, calls `hooks.beforeItem`, then delegates to worklist `run`;
  - `reduce` expands children, applies limits, records `item_completed` / `item_failed` / `item_skipped`, enqueues children, and updates accumulator;
  - `finalize` maps to worklist output.
- default FIFO, fail-fast, over-depth skip, fanout truncation, and `exhausted` when limits stop with frontier remaining.

Tests:

- Add tests for root-only success, child expansion, exhausted frontier, depth skip, fanout truncation, failure, and output shape.

Acceptance criteria:

- `pamWorklist(...)` composes `DurableWorklistService` with `pamLoop(...)`.
- Worklist results include item history and current frontier.
- Canonical topology comes from `pam.worklist.*` events.
- No RLM-specific behavior appears in generic code.

### Step 2.3 — Add generic worklist observations/checkpoints

Files:

- `packages/pam/src/std/pamWorklist.ts`.

Implement:

- `observation: "summary"` support using `flow.observe(...)`;
- `checkpoint: "each-item" | "on-change"` support using `flow.checkpoint(...)`;
- `metadata.pamWorklist` enrichment on observations and iteration records.

Tests:

- Verify observation and checkpoint IDs link to the item/iteration `nodeRunId`.
- Verify lifecycle events contain worklist ID, item ID, parent ID, depth, ordinal, status, and child item IDs.

Acceptance criteria:

- Worklist topology can be rebuilt from lifecycle events even if observations are absent.
- Metadata enriches projections but is not the sole source of truth.

### Step 2.4 — Implement `projectPamWorklist(...)`

Files:

- `packages/pam/src/std/pamWorklist.ts`.

Implement:

- convenience projection from `DurableExecutionIndex` using kernel `WorklistProjection` maps;
- enrichment from observations, context handles, and session bindings by `nodeRunId`;
- output groups: frontier/running/completed/failed/skipped.

Tests:

- Build an in-memory execution log, run `pamWorklist(...)`, build index, and assert `projectPamWorklist(...)` reconstructs topology from `pam.worklist.*` events.

Acceptance criteria:

- Projection does not depend on in-memory `pamWorklist(...)` result.
- Projection works from durable worklist events alone.

### Step 2.5 — Export generic worklist APIs

Files:

- `packages/pam/src/std/index.ts`;
- `packages/pam/src/sdk/index.ts`.

Implement:

- Add value and type exports.

Tests:

- SDK export smoke in `worklist.test.ts`.

Acceptance criteria:

- Existing SDK imports still compile.
- `pamWorklist` and `projectPamWorklist` are publicly accessible.

## Phase 3 — Generic projection/UI integration

### Step 3.1 — Add worklist projection sections

Files:

- `packages/pam/src/services/projections.ts`.

Implement:

- worklist ProgramRun detection from kernel worklist projections (`index.worklistsById` / `index.worklistItemsByRun`), with `metadata.pamWorklist` only as fallback;
- `pamWorklistProjectionSections(...)`;
- sections added by `specializedProgramRunSections(...)`.

Tests:

- Add to `packages/pam/test/loop-rlm-projections.test.ts` or create a dedicated projection test.

Acceptance criteria:

- `/pam inspect programRun:<id>` can show generic worklist sections through projection service.
- Existing `PamLoop` sections still appear for normal `pamLoop` and Ralph profile runs.
- Ralph runs are not misclassified as worklists.

### Step 3.2 — Decide on watcher UI deferral

Recommended phase-2 default: do not add a dedicated TUI watcher yet.

Acceptance criteria:

- Existing inspect/topology/timeline projection routes are enough for initial rollout.
- Any dedicated watcher is tracked as follow-up work.

## Phase 4 — RLM profile migration

### Step 4.1 — Create RLM worklist adapter helpers

Files:

- `packages/pam/src/std/rlmWorkspace.ts`.

Implement helpers:

- convert `PamWorklistItem<{ prompt; payload }>` to `RlmWorkItem<TPayload>`;
- convert `RlmStepResult<TPayload>` to `PamWorklistExpansion<{ prompt; payload }>`;
- build canonical worklist lifecycle payloads and dual enrichment metadata:
  - `pam.worklist.*` event payloads;
  - `metadata.pamWorklist`;
  - `metadata.rlmWorkspace`;
- build RLM-compatible observation IDs;
- build RLM-compatible context handle/session binding IDs.

Tests:

- Add focused unit tests if helpers are exported only for tests; otherwise cover via integration.

Acceptance criteria:

- Adapter helpers preserve root/child IDs, parent IDs, depth, prompt, payload, and status mapping.

### Step 4.2 — Move RLM scheduling to `pamWorklist(...)`

Files:

- `packages/pam/src/std/rlmWorkspace.ts`.

Implement:

- Replace manual queue loop with `pamWorklist(...)`, which records canonical `pam.worklist.*` lifecycle events.
- Keep RLM-specific kernel services in hooks:
  - budget allocation/consumption;
  - context handle creation/peek;
  - session binding selection;
  - RLM observations.
- Preserve `runRlmWorkspace(...)` output shape.
- Use external terminal mode if `runRlmWorkspace(...)` continues to emit custom terminal events.

Tests:

- Run existing `rlm-workspace.test.ts` and update only where generic worklist changes are intended.

Acceptance criteria:

- Source-compatible `runRlmWorkspace(...)`.
- `projectRlmWorkspace(...)` remains correct.
- `projectPamWorklist(...)` can also project RLM workspace topology.
- RLM no longer owns the generic frontier scheduling algorithm.

### Step 4.3 — Preserve projection compatibility

Files:

- `packages/pam/src/std/rlmWorkspace.ts`;
- `packages/pam/src/services/projections.ts`;
- `packages/pam/test/loop-rlm-projections.test.ts`.

Implement:

- `projectRlmWorkspace(...)` supports explicit `pam.worklist.*` events, legacy RLM metadata, and generic enrichment metadata.
- Projection sections continue to show RLM workspace/frontier/completed/failed/context/budget/artifact sections.

Tests:

- Existing RLM projection tests pass with updated expectations.
- Add explicit assertions for `pam.worklist.*` events and `metadata.pamWorklist`.

Acceptance criteria:

- Existing users inspecting `std.rlm.workspace` still see RLM sections.
- Generic worklist sections are also available, or intentionally suppressed for RLM if UX would be duplicative. If suppressed, document the choice in code comments/tests.

### Step 4.4 — Standard program compatibility check

Files:

- `packages/pam/src/programs/standardPrograms.ts` if needed.

Implement:

- Keep `std.rlm.workspace` behavior and input schema compatible.
- Avoid duplicate terminal ProgramRun events.

Tests:

- Add/adjust standard program test if one exists for `std.rlm.workspace`; otherwise add one.

Acceptance criteria:

- `runProgramService(..., { program: "std.rlm.workspace" })` succeeds.
- ProgramRun status and projections are correct.

## Phase 5 — Documentation updates after implementation

Files:

- `packages/pam/README.md`;
- `packages/pam/docs/durable-behaviors.md`;
- optionally `packages/pam/docs/programs.md`.

Implement:

- Add `pamWorklist(...)` example.
- Update RLM docs to describe it as a profile over `pamWorklist(...)`.
- Document phase-2/deferred status of `flow.worklist(...)` and Flow IR `worklist` if still deferred.

Tests:

- Documentation-only; no tests required beyond normal typecheck/test gate if source already changed.

## Phase 6 — Optional `flow.worklist(...)` evaluation

Do not start until phases 1–5 are merged and stable.

Decision checklist:

- Are multiple users asking for runtime-level `flow.worklist(...)` ergonomics?
- Can it be implemented without `flow.ts` importing `src/std/**`?
- Are scheduler semantics stable enough to duplicate/lower at runtime layer?
- Are projection and budget semantics already covered by tests?

If yes, design a small follow-up RFC or implementation note before coding.

## Phase 7 — Optional Flow IR `worklist` evaluation

Do not start until the durable worklist primitive, typed `pamWorklist(...)`, and any `flow.worklist(...)` decision are stable.

Decision checklist:

- Are generated/model-authored workflows blocked by lack of a declarative dynamic frontier primitive?
- Can item and child outputs be validated at IR boundaries?
- Are policy limits (`maxWorklistItems`, `maxWorklistDepth`, `maxWorklistFanout`) clear?
- Does executor callback design avoid arbitrary generated code execution?

If yes, design Flow IR additions as a separate reviewable change set.

## Recommended validation sequence for implementation PRs

From `packages/pam` while iterating:

```bash
bun test test/worklist.test.ts
bun test test/rlm-workspace.test.ts
bun test test/loop-rlm-projections.test.ts
```

Before handoff for PAM runtime/storage changes:

```bash
bun run typecheck:pam
bun run test:pam
```

Before larger cross-package handoff from repo root:

```bash
bun run test:local-gate
```

Use narrower commands first; report all commands and skipped tests.
