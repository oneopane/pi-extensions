# 05 — Testing, rollout, and risks

## Testing strategy

Follow root `TESTING.md`:

- cheapest deterministic proof first;
- package-local PAM tests while iterating;
- no real LLMs by default;
- report commands, pass/fail, skipped tests, and generated artifact hygiene.

## Test layers

### 1. Durable frontier primitive tests

Target file:

```text
packages/pam/test/worklist.test.ts
```

Coverage:

- `DurableWorklistService` emits `pam.worklist.created`;
- item enqueue/start/complete/fail/skip methods emit explicit lifecycle events;
- `buildDurableExecutionIndex(...)` reconstructs worklist and item projections from only `pam.worklist.*` events;
- pending/running/completed/failed/skipped frontier groups are correct;
- worklist and worklist item refs appear in `objectsByRef` / `timelineByRef`.

Why: proves the frontier is explicit and durable before the typed scheduler uses it.

### 2. Pure typed worklist helper tests

Target file:

```text
packages/pam/test/worklist.test.ts
```

Coverage:

- seed normalization;
- root ID and child ID generation;
- FIFO selection;
- status ranking;
- depth/fanout limit application;
- metadata generation;
- JSON snapshot behavior.

Why: catches scheduler logic before full integration complexity.

### 3. `pamWorklist(...)` integration tests

Target file:

```text
packages/pam/test/worklist.test.ts
```

Use `InMemoryPamExecutionLog` and `createFlow(...)`.

Coverage:

1. root-only worklist succeeds;
2. root expands to children and processes FIFO;
3. `maxItems` returns `exhausted` and preserves frontier;
4. `maxDepth` skips over-depth items;
5. `maxFanout` truncates children;
6. fail-fast item failure returns `failed` and records failed item;
7. schema failures return `output_invalid`;
8. explicit `pam.worklist.*` lifecycle events are emitted for each item transition;
9. summary observations include `metadata.pamWorklist` enrichment;
10. checkpoints link to item/iteration `nodeRunId`;
11. `flow.loop(...)` emits `loop.iteration` NodeRuns and loop events;
12. ProgramRun terminal events occur only after item lifecycle events, item work, and hooks finish.

### 4. Generic projection tests

Target files:

```text
packages/pam/test/worklist.test.ts
packages/pam/test/loop-rlm-projections.test.ts
```

Coverage:

- `projectPamWorklist(...)` rebuilds items from explicit durable `pam.worklist.*` events.
- Projection derives frontier/completed/failed/skipped groups correctly.
- Parent/child topology is derived from `parentItemId` / `childItemIds`.
- Context handles and session bindings are joined by `nodeRunId` when available.
- `/pam inspect` projection sections include generic worklist sections.

### 5. RLM compatibility tests

Target files:

```text
packages/pam/test/rlm-workspace.test.ts
packages/pam/test/loop-rlm-projections.test.ts
```

Existing expectations to preserve:

- result status, processed count, and frontier;
- completed/frontier item IDs;
- context handles of kind `rlm-work-item`;
- fresh child session bindings and agent ID propagation;
- durable budget counters `rlmCalls`, `rlmFanout`, and context-read counters;
- artifact refs on completed observations;
- RLM projection sections.

New expectations:

- RLM emits explicit `pam.worklist.*` lifecycle events.
- RLM observations also include `metadata.pamWorklist` enrichment.
- `projectPamWorklist(...)` can project an RLM workspace from worklist events.
- Generic scheduling is handled by `pamWorklist(...)` rather than a bespoke queue loop.

### 6. Standard program tests

Target file candidates:

```text
packages/pam/test/std-loop.test.ts
packages/pam/test/programs*.test.ts
```

Coverage:

- `std.rlm.workspace` still runs through `runProgramService(...)`.
- ProgramRun status is correct for success and exhaustion.
- No duplicate terminal events are emitted.

### 7. FlowRuntime regression tests

Target file:

```text
packages/pam/test/flow.test.ts
```

Phase 1 should not require new `flow.test.ts` coverage because `FlowRuntime` should not change. Run targeted tests if worklist changes reveal terminal, loop, budget, or projection regressions.

### 8. Flow IR regression tests

Target file:

```text
packages/pam/test/flow-ir.test.ts
```

Phase 1 should not change Flow IR. Run only if a later phase adds Flow IR `worklist`.

## Suggested validation commands

From repo root for package scripts:

```bash
bun run typecheck:pam
bun run test:pam
```

From `packages/pam` during tight iteration:

```bash
bun test test/worklist.test.ts
bun test test/rlm-workspace.test.ts
bun test test/loop-rlm-projections.test.ts
```

Before a larger handoff from repo root:

```bash
bun run test:local-gate
```

## Rollout plan

### Stage 1 — Add explicit durable frontier primitive

- Add `DurableWorklistService` and `pam.worklist.*` lifecycle events.
- Add kernel projection support in `buildDurableExecutionIndex(...)`.
- Do not expose `pamWorklist(...)` publicly until primitive tests pass.

Rollback:

- Remove the new service/events/projector support if no standard behavior has migrated.

### Stage 2 — Add generic worklist behind SDK export

- Add `pamWorklist(...)` and `projectPamWorklist(...)`.
- Compose `pamWorklist(...)` from `DurableWorklistService` plus `pamLoop(...)`.
- Do not migrate RLM yet.
- Validate generic behavior and projections.

Rollback:

- Remove new SDK/std exports and the typed combinator while leaving or reverting the kernel primitive depending on whether it has callers.

### Stage 3 — Add projection/UI support

- Add generic worklist sections to projection service.
- Keep this additive.
- Avoid TUI watcher changes until core behavior is stable.

Rollback:

- Revert projection sections; durable worklist events remain readable by lower-level inspect/timeline.

### Stage 4 — Migrate RLM internals

- Refactor `runRlmWorkspace(...)` to call `pamWorklist(...)`.
- Preserve public API and RLM metadata.
- Optionally dual-emit legacy `std.rlm.step` child NodeRuns during migration.

Rollback:

- Revert `rlmWorkspace.ts` to bespoke scheduling while keeping generic `pamWorklist(...)` available.
- Because no storage migration is introduced, rollback is source-level only.

### Stage 5 — Update docs and examples

- Update package README and durable behavior docs.
- Add examples only after tests prove the API.

Rollback:

- Revert docs/examples if API naming changes before release.

### Stage 6 — Evaluate runtime/IR conveniences

- Decide separately whether `flow.worklist(...)` or Flow IR `worklist` is justified.
- Treat each as a separate reviewable change.

## Migration compatibility

### API compatibility

`runRlmWorkspace(...)` should remain source-compatible in phase 1:

- same required options;
- same result fields;
- same exported RLM types.

Optional additions, if any, must be additive.

### Event compatibility

Preserve or dual-emit:

- `pam.program_run.started` / terminal ProgramRun events for `std.rlm.workspace`;
- explicit `pam.worklist.*` lifecycle events for new runs;
- RLM observation IDs and `metadata.rlmWorkspace`;
- `metadata.pamWorklist` enrichment for compatibility/generic views;
- context handle and session binding IDs;
- budget counters.

If physical `std.rlm.step` NodeRuns are replaced by generic `loop.iteration` nodes, handle as a documented migration with tests and projection compatibility. The recommended safer first migration is dual-node compatibility.

### Projection compatibility

`projectRlmWorkspace(...)` must read old and new sources:

- new canonical source: `pam.worklist.*` events with `profile: "rlm"` or matching `worklistId`;
- old compatibility source: `metadata.rlmWorkspace`;
- enrichment/fallback source: `metadata.pamWorklist`.

Generic `projectPamWorklist(...)` should not require RLM metadata.

### Storage compatibility

No new storage tables, files, or migrations are recommended in phase 1. Worklist projections are rebuilt from durable `pam.worklist.*` events.

## Observability and projection validation

A successful implementation should make these inspection paths meaningful:

```text
/pam inspect programRun:<id>
/pam topology programRun:<id>
/pam timeline programRun:<id>
/pam lineage observation:<id>
```

Projection validation checklist:

- ProgramRun status matches worklist result status.
- NodeRuns are complete before terminal ProgramRun events.
- Worklist item rows are derived from `pam.worklist.*` events and include item ID, parent ID, depth, status, nodeRunId, summary, and child IDs.
- Context handles and session bindings are linked to the correct work item.
- Budget summary includes loop/worklist counters and profile-specific counters.
- RLM-specific projection remains as useful as before.

## Risks and mitigations

### Risk: duplicate terminal ProgramRun events

Cause: `flow.loop(...)` emits terminal events automatically unless terminal mode is external, while legacy `runRlmWorkspace(...)` manually emits terminal events.

Mitigation:

- For RLM migration, either rely fully on the flow terminal event or create/use a flow with `terminalMode: "external"` and let `runRlmWorkspace(...)` emit the custom terminal event.
- Add tests asserting exactly one terminal event.

### Risk: status mismatch between `maxCalls`, `maxTurns`, and `flow.loop` exhaustion

Cause: RLM `maxCalls` counts processed items, while underlying `flow.loop` iterations count scheduler turns including skipped items.

Mitigation:

- Model `maxItems` and `maxTurns` separately.
- Set RLM `maxItems = maxCalls`.
- Derive or require a conservative `maxTurns` safety bound.
- Return `exhausted` when `maxItems` stops scheduling while frontier remains.

### Risk: breaking RLM topology expectations

Cause: `pamWorklist(...)` uses explicit worklist lifecycle events plus `loop.iteration` scheduling-turn NodeRuns, while current RLM emits `std.rlm.step` NodeRuns.

Mitigation:

- Use temporary dual-node compatibility in RLM profile if existing tests/UI require `std.rlm.step`.
- Update projections to understand both generic and legacy node shapes.
- Document any eventual deprecation.

### Risk: generic worklist absorbs RLM semantics

Cause: adding context/session defaults, RLM budget names, or prompt semantics to generic worklist.

Mitigation:

- Keep generic code role-neutral.
- Put RLM behavior in `rlmWorkspace.ts` hooks/profile.
- Review imports: `pamWorklist.ts` should not import RLM types.

### Risk: mutable tree or metadata-only topology becomes hidden source of truth

Cause: storing the full worklist tree in state files/tables, or inferring topology only from observations.

Mitigation:

- Store canonical topology as explicit `pam.worklist.*` durable lifecycle events.
- Use observation/loop metadata only as enrichment or compatibility fallback.
- Rebuild projections from event logs.
- Add tests that build a fresh `DurableExecutionIndex` and project worklist topology without using in-memory result objects.

### Risk: phase-1 API over-design

Cause: trying to support priority queues, parallel processing, Flow IR, and runtime API all at once.

Mitigation:

- Start with sequential FIFO and a small set of extension points.
- Defer priority/custom selection, parallelism, `flow.worklist(...)`, and Flow IR `worklist`.

### Risk: hooks introduce ordering bugs

Cause: profile hooks may emit observations, node events, context handles, or budgets before/after generic item status transitions inconsistently.

Mitigation:

- Define hook order explicitly:
  1. select item;
  2. record `pam.worklist.item_started`; 
  3. `beforeItem` durable setup;
  4. map/run;
  5. expand children;
  6. record `pam.worklist.item_completed` / `item_failed` / `item_skipped` and enqueue child events;
  7. `afterItem` profile observations;
  8. checkpoint/observation summary.
- Test event ordering for RLM success and failure.

### Risk: Flow IR generated workflows remain unable to express worklists

Cause: deferring IR support.

Mitigation:

- Document the deferral.
- Allow trusted TypeScript programs to use `pamWorklist(...)` immediately.
- Revisit IR after API/projection semantics stabilize.

## Acceptance criteria summary

- Explicit durable worklist/frontier lifecycle events exist and are tested independently.
- Generic worklist scheduling composes the frontier primitive with a loop driver and is tested independently.
- RLM is a profile over the generic scheduler.
- Durable projections rebuild worklist topology from `pam.worklist.*` events.
- RLM public behavior remains compatible.
- No new mutable tree storage or storage migration is introduced.
- `flow.worklist(...)` and Flow IR `worklist` remain deferred unless separately justified.
