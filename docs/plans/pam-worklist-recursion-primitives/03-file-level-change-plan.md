# 03 — File-level change plan

This plan is for future implementation agents. It intentionally describes source/test changes without applying them in this RFC session.

## Phase-1 source changes

### `packages/pam/src/kernel/runtime/worklist.ts` — new file

Purpose: explicit durable worklist/frontier item lifecycle primitive.

Add:

- `DurableWorklistService` with methods:
  - `createWorklist(...)`;
  - `enqueueItem(...)`;
  - `startItem(...)`;
  - `completeItem(...)`;
  - `failItem(...)`;
  - `skipItem(...)`.
- lifecycle input types:
  - `CreateWorklistInput`;
  - `EnqueueWorklistItemInput`;
  - `StartWorklistItemInput`;
  - `CompleteWorklistItemInput`;
  - `FailWorklistItemInput`;
  - `SkipWorklistItemInput`.
- event payload helpers for:
  - `pam.worklist.created`;
  - `pam.worklist.item_enqueued`;
  - `pam.worklist.item_started`;
  - `pam.worklist.item_completed`;
  - `pam.worklist.item_failed`;
  - `pam.worklist.item_skipped`.

Implementation notes:

- This file should depend only on kernel execution-log/runtime types and `Json`.
- It must not import `pamLoop`, `pamWorklist`, or RLM symbols.
- It should be role-neutral: no prompt, workspace, or RLM semantics.
- Lifecycle events are the canonical source for worklist topology and item status.

### `packages/pam/src/kernel/runtime/types.ts`

Add projection types:

- `WorklistProjection`;
- `WorklistItemProjection`;
- `WorklistItemStatus` or reuse a kernel-level status union;
- maps on `DurableExecutionIndex`, for example:
  - `worklistsById: Map<string, WorklistProjection>`;
  - `worklistItemsById: Map<string, WorklistItemProjection>`;
  - `worklistItemsByRun: Map<string, WorklistItemProjection[]>`.

### `packages/pam/src/kernel/runtime/projectors.ts`

Add worklist event projection support:

- parse `pam.worklist.*` events;
- update `WorklistProjection` and `WorklistItemProjection` by latest lifecycle transition;
- link worklist objects into `objectsByRef`, e.g. `worklist:<id>` and `worklistItem:<worklistId>:<itemId>`;
- add worklist events to `timelineByRef` for ProgramRuns, worklists, and worklist items.

### `packages/pam/src/kernel/runtime/index.ts`

Export the new worklist runtime module:

```ts
export * from "./worklist";
```

### `packages/pam/src/std/pamWorklist.ts` — new file

Purpose: generic durable dynamic worklist/frontier combinator composed from `DurableWorklistService` plus `pamLoop(...)` / `flow.loop(...)`.

Add:

- status types:
  - `PamWorklistStatus`;
  - `PamWorklistItemStatus`;
  - `PamWorklistStrategy`.
- public item/option/result/projection types:
  - `PamWorklistSeed<TItem>`;
  - `PamWorklistItem<TItem>`;
  - `PamWorklistExpansion<TItem>`;
  - `PamWorklistAccumulatorReduction<TAccumulator>`;
  - `PamWorklistOptions<...>`;
  - `PamWorklistIterationRecord<...>`;
  - `PamWorklistResult<...>`;
  - `PamWorklistProjection<TItem>`;
  - `PamWorklistMetadata`;
  - `PamWorklistHooks<...>`.
- exported functions:
  - `pamWorklist(...)`;
  - `projectPamWorklist(...)`.
- small pure helpers, kept testable:
  - normalize seeds;
  - allocate root/child item IDs;
  - select next item by strategy;
  - apply depth/fanout limits;
  - item status ranking for projections;
  - metadata builder.

Implementation notes:

- Implement scheduling with `pamLoop(...)` from `packages/pam/src/std/pamLoop.ts` as the repeated-turn driver.
- Use `DurableWorklistService` for canonical lifecycle events; do not rely on observation metadata as the only source of truth.
- Do not import RLM-specific symbols.
- Keep phase 1 sequential.
- Use `metadata.pamWorklist` consistently as enrichment/cross-reference metadata.
- Use `flow.observe(...)` / `flow.checkpoint(...)` only for generic summary observation/checkpoint behavior.
- Let profiles use hooks for context/session/budget behavior.

### `packages/pam/src/std/index.ts`

Current exports:

```ts
export * from "./autonomousLoop";
export * from "./pamLoop";
export * from "./ralphProfile";
export * from "./recursiveLoop";
export * from "./rlmWorkspace";
```

Expected change:

```ts
export * from "./pamWorklist";
```

Place near `pamLoop` to reflect the combinator layer.

### `packages/pam/src/sdk/index.ts`

Current SDK exports include `pamLoop`, Ralph helpers, recursive helpers, `projectRlmWorkspace`, and `runRlmWorkspace` from `../std`.

Expected change:

- Add value exports:
  - `pamWorklist`;
  - `projectPamWorklist`.
- Add type exports:
  - all public `PamWorklist*` types.

Keep exports additive to avoid breaking existing SDK imports.

### `packages/pam/src/std/rlmWorkspace.ts`

Purpose after refactor: RLM profile over generic `pamWorklist(...)`.

Preserve public exports:

- `RlmWorkspaceStatus`;
- `RlmWorkItemStatus`;
- `RlmWorkItem<TPayload>`;
- `RlmStepInput<TPayload>`;
- `RlmStepResult<TPayload>`;
- `RunRlmWorkspaceOptions<TPayload>`;
- `RlmWorkspaceRunResult<TPayload>`;
- `RlmWorkspaceProjection<TPayload>`;
- `projectRlmWorkspace(...)`;
- `runRlmWorkspace(...)`.

Expected internal changes:

1. Import `createFlow` and `pamWorklist`.
2. Create a `FlowRuntime` for the workspace when callers do not provide one.
   - Use `flowId: programRunId`.
   - Use `programId: "std.rlm.workspace"`.
   - Use the caller-provided `PamExecutionLog`.
   - Prefer `terminalMode: "external"` if `runRlmWorkspace(...)` continues to emit the custom RLM terminal output itself.
3. Replace the manual FIFO `while (queue.length && processed < maxCalls)` scheduler with `pamWorklist(...)`.
4. Keep RLM-specific hooks/services in this file:
   - allocate/consume `rlmCalls`, `rlmDepth`, `rlmFanout` budgets;
   - create context handles using `DurableSessionContextService`;
   - call `peekContext(...)` for context-read accounting;
   - select fresh child sessions using `defaultRlmChildSessionSelection(...)`;
   - emit RLM frontier/completed/failed/skipped observations.
5. Emit canonical `pam.worklist.*` events for every RLM item lifecycle transition. Add `metadata.pamWorklist` to RLM observations while preserving `metadata.rlmWorkspace`.
6. Preserve item ID factories:
   - root `itemId` remains `root`;
   - child item IDs remain `${parentId}.${index + 1}`.
7. Preserve result shape:
   - `workspaceId`;
   - `programRunId`;
   - `status`;
   - `processed`;
   - `frontier`;
   - `observations`;
   - optional `error`.
8. Update `projectRlmWorkspace(...)` to support:
   - explicit `pam.worklist.*` events where `profile === "rlm"` or `worklistId === workspaceId`;
   - legacy `metadata.rlmWorkspace`;
   - generic `metadata.pamWorklist` as enrichment/fallback.

NodeRun compatibility option:

- In the first migration, keep legacy `std.rlm.step` child NodeRun emission inside RLM hooks if tests/UI still require it.
- Set `profileNodeRunId` in the worklist lifecycle payload or `metadata.pamWorklist` to the legacy `std.rlm.step` node when dual nodes are emitted.
- Long-term, generic `loop.iteration` nodes should be enough for worklist item execution.

### `packages/pam/src/services/projections.ts`

Current relevant functions:

- `pamLoopProjectionSections(...)`;
- `rlmWorkspaceId(...)`;
- `rlmProjectionSections(...)`;
- `specializedProgramRunSections(...)`.

Expected changes:

1. Import `projectPamWorklist` and any public projection types from `../std`, or read kernel `WorklistProjection` directly if more appropriate.
2. Add generic worklist detection:
   - scan `index.worklistsById` / `index.worklistItemsByRun` for worklists tied to a ProgramRun;
   - use `metadata.pamWorklist.worklistId` only as compatibility fallback;
   - avoid classifying all pamLoops as worklists.
3. Add `pamWorklistProjectionSections(...)` with sections such as:
   - `PamWorklist` summary;
   - `PamWorklist frontier`;
   - `PamWorklist running`;
   - `PamWorklist completed`;
   - `PamWorklist failed`;
   - `PamWorklist skipped`;
   - `PamWorklist observations`;
   - `PamWorklist budget summary`;
   - `PamWorklist context inspectors`;
   - `PamWorklist artifact refs`.
4. Add these sections in `specializedProgramRunSections(...)` before RLM-specific sections or immediately after generic `PamLoop` sections.
5. Keep RLM sections for `std.rlm.workspace` compatibility.

### `packages/pam/src/programs/standardPrograms.ts`

Current `std.rlm.workspace` standard runner calls `runRlmWorkspace(...)`.

Expected changes:

- Ideally no public behavior change.
- If `RunRlmWorkspaceOptions` gains an optional `flow`, decide whether to pass `ctx.flow` only if terminal behavior is safe.
- Safer phase-1 path: keep `std.rlm.workspace` calling `runRlmWorkspace(...)` with `log`, `programRunId`, and input fields as today. Let `runRlmWorkspace(...)` construct an internal external-terminal flow for `pamWorklist(...)` if needed.

### `packages/pam/src/flow.ts`

Recommended phase-1 change: **none**.

Do not add `FlowRuntime.worklist(...)` in phase 1.

Potential later changes:

- Add `FlowRuntime.worklist(...)` only after scheduler semantics stabilize.
- Avoid importing `src/std/pamWorklist.ts` from `flow.ts` because `src/std/**` already imports from `flow.ts`; factor shared lower-level queue logic first if needed.
- Consider `FlowRuntime` budget/context/session helper methods only if multiple standard behaviors need them.

### `packages/pam/src/kernel/flow-ir/nodes.ts`

Recommended phase-1 change: **none**.

Potential later changes for Flow IR `worklist`:

- Add `"worklist"` to `FlowNodeKind`.
- Add `WorklistNode` with `body`, `seedRef`, `expandRef`, `maxItems`, `maxDepth`, `maxFanout`, and `strategy`.
- Extend validators for required child body and non-negative limits.
- Extend `FlowIrPolicy` with `maxWorklistItems`, `maxWorklistDepth`, and `maxWorklistFanout`.

### `packages/pam/src/kernel/flow-ir/executor.ts`

Recommended phase-1 change: **none**.

Potential later changes:

- Add executor support for `WorklistNode`.
- Add callbacks:
  - `resolveWorklistSeeds?(node)`;
  - `resolveWorklistChildren?(node, itemResult)`.
- Emit generic worklist metadata compatible with `projectPamWorklist(...)`.

### `packages/pam/docs/durable-behaviors.md`

Future documentation update after implementation:

- Add a `Generic pamWorklist example` section after `Generic pamLoop example`.
- Update `RLM workspace example` to state that RLM is an opinionated profile over `pamWorklist(...)`.
- Update explicit deferrals to say Flow IR `worklist` remains deferred unless implemented.

### `packages/pam/README.md`

Future documentation update after implementation:

- Add `pamWorklist` to the durable standard behavior examples.
- Update the standard durable behavior list from “recursive loops, and RLM workspaces” to clarify:
  - `pamLoop` for linear reducer loops;
  - `pamWorklist` for dynamic frontier work;
  - Ralph and RLM as profiles.

## Phase-1 test changes

### `packages/pam/test/worklist.test.ts` — new file

Add deterministic unit/integration tests for the durable worklist primitive and generic `pamWorklist(...)`:

1. FIFO root/child expansion.
2. LIFO selection if phase 1 includes it; otherwise omit until implemented.
3. `maxItems` stops with `exhausted` and preserves frontier.
4. `maxDepth` skips over-depth items and records skipped status.
5. `maxFanout` truncates/enforces child enqueues.
6. Fail-fast item failure stops the worklist and records failed status.
7. Schema invalidity maps to `output_invalid`.
8. Checkpoint/observation options link to the item/iteration node.
9. `DurableWorklistService` emits explicit `pam.worklist.*` events.
10. `buildDurableExecutionIndex(...)` projects worklist and item status from those events.
11. `projectPamWorklist(...)` rebuilds topology from explicit durable worklist events, using metadata only as enrichment/fallback.
12. SDK export smoke: `typeof sdk.pamWorklist === "function"`.

### `packages/pam/test/rlm-workspace.test.ts`

Update to assert that RLM behavior is preserved while scheduling is generic:

- Existing expectations should remain:
  - decomposition result status/processed/frontier;
  - completed/frontier item IDs;
  - context handles of kind `rlm-work-item`;
  - fresh session bindings;
  - `rlmCalls`, `rlmFanout`, and context-read budget counters;
  - artifact refs on completed observations.
- Add expectations:
  - RLM emits `pam.worklist.*` lifecycle events;
  - RLM observations include `metadata.pamWorklist`;
  - `projectPamWorklist(...)` can project the same workspace from worklist events;
  - `runRlmWorkspace(...)` does not implement its own manual queue loop anymore if a source-level assertion is acceptable.

### `packages/pam/test/loop-rlm-projections.test.ts`

Update/add projection tests:

- Generic `PamWorklist` sections appear for a worklist ProgramRun.
- RLM-specific sections still appear for `std.rlm.workspace`.
- RLM projection can rebuild from dual metadata.
- Topology expectations should allow either:
  - legacy `std.rlm.step` child nodes during compatibility mode; or
  - generic `loop.iteration` worklist nodes after legacy nodes are removed.

### `packages/pam/test/std-loop.test.ts`

Likely no changes unless shared projection behavior changes.

Optional additions:

- Assert Ralph remains a `pamLoop` profile and does not pick up worklist metadata.

### `packages/pam/test/flow.test.ts`

Recommended phase-1 change: **none**.

Later if `flow.worklist(...)` is added:

- add runtime tests for worklist events, status, budgets, and terminal invariants.

### `packages/pam/test/flow-ir.test.ts`

Recommended phase-1 change: **none**.

Later if Flow IR `worklist` is added:

- add validation, policy, executor, budget, and projection tests for `worklist` nodes.

## Dependency-aware change graph

```text
1. DurableWorklistService + pam.worklist.* events
   -> 2. Kernel worklist projections in buildDurableExecutionIndex
      -> 3. pamWorklist pure types/helpers
         -> 4. pamWorklist implementation over DurableWorklistService + pamLoop
            -> 5. projectPamWorklist convenience projection
               -> 6. std/sdk exports
                  -> 7. generic projection sections
                     -> 8. RLM profile refactor over pamWorklist
                        -> 9. RLM projection compatibility updates
                           -> 10. standard program/doc/test updates
```

Do not start `flow.worklist(...)` or Flow IR `worklist` until steps 1–10 are merged and tested.
