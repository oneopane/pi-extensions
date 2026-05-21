# Open questions

## Blocking questions

No blocking questions are known. The required files reviewed for this RFC did not contradict the prior handoff.

If implementation discovers a contradiction, pause and update this file before changing source.

## Non-blocking questions with recommended resolutions

### 1. Public name: `pamWorklist`, `pamFrontier`, or both?

Recommendation: use `pamWorklist(...)` as the public name.

Rationale:

- “Worklist” covers BFS, DFS, crawlers, tree search, decomposition, map-expand-reduce, and RLM.
- “Frontier” is an important internal concept but can be a field/type name.
- Avoid aliases in phase 1 to keep docs/tests/search simple.

### 2. What should the explicit durable frontier primitive be named?

Recommendation: add `DurableWorklistService` and `pam.worklist.*` event types.

Candidate event family:

```text
pam.worklist.created
pam.worklist.item_enqueued
pam.worklist.item_started
pam.worklist.item_completed
pam.worklist.item_failed
pam.worklist.item_skipped
```

Rationale:

- “Worklist” matches the public typed combinator.
- The event family is explicit enough for projections and future Flow IR lowering.
- “Frontier” should remain conceptual/internal unless a better naming convention emerges during implementation.

### 3. Should `flow.worklist(...)` be phase 1?

Recommendation: no.

Rationale:

- The explicit durable primitive plus typed combinator layer is the right place to prove semantics before adding a FlowRuntime convenience.
- `flow.ts` should not import `src/std/pamWorklist.ts` because `src/std/**` already imports from `flow.ts`.
- A runtime method should be added only if it can share lower-level queue logic without layering cycles.

### 4. Should Flow IR get a `worklist` node immediately?

Recommendation: no; defer.

Rationale:

- Flow IR needs explicit generated-behavior boundaries for seed resolution and child expansion.
- Policy bounds need design: `maxWorklistItems`, `maxWorklistDepth`, `maxWorklistFanout`.
- The explicit durable lifecycle primitive and typed `pamWorklist(...)` schemas should stabilize first.

### 5. Should FlowRuntime expose context, budget, or session helpers for worklist?

Recommendation: not in phase 1.

Rationale:

- `pamWorklist(...)` can remain generic and use `flow.observe(...)` / `flow.checkpoint(...)`.
- RLM-specific context/session/budget behavior can live in RLM profile hooks using existing kernel services.
- Add runtime helpers later only if multiple profiles need them.

### 6. What status vocabulary should `PamWorklistIterationRecord` use?

Recommendation:

- Worklist run status should align with `PamLoopStatus`:
  - `succeeded`, `exhausted`, `failed`, `blocked`, `cancelled`, `paused`, `output_invalid`, `timeout`.
- Item status should include:
  - `pending`, `running`, `completed`, `failed`, `skipped`, plus propagated terminal statuses `blocked`, `cancelled`, `paused`, `output_invalid`, `timeout`.

Rationale:

- This preserves compatibility with existing loop/flow status handling.
- It allows skipped items without marking the whole worklist failed.

### 7. How much of `projectRlmWorkspace()` should remain unchanged?

Recommendation: keep public projection shape unchanged in phase 1.

Rationale:

- Existing `/pam inspect` and tests expect RLM-specific sections.
- `projectRlmWorkspace(...)` should become a compatibility projection that can read explicit `pam.worklist.*` events, legacy `metadata.rlmWorkspace`, and `metadata.pamWorklist` enrichment/fallback.

### 8. Should worklist support FIFO/LIFO/priority/custom selection in phase 1?

Recommendation: implement FIFO first; optionally include LIFO if trivial. Defer priority/custom selection.

Rationale:

- Current RLM is FIFO.
- Priority/custom selection increases API and projection complexity.
- A `strategy` field can reserve space for later expansion.

### 9. Should `pamWorklist(...)` support parallel item processing?

Recommendation: no in phase 1.

Rationale:

- Sequential processing is enough to migrate current RLM.
- Parallel dynamic frontiers create harder budget, ordering, projection, and cancellation semantics.
- Later parallelism should likely use `flow.parallel(...)` or a dedicated bounded worker model.

### 10. What UI/projection changes are necessary?

Recommendation: add generic projection sections only; defer a dedicated TUI watcher.

Rationale:

- Existing inspect/topology/timeline paths can show useful worklist data.
- The loop watcher is currently `pamLoop`-specific and session-grouping-heavy.
- A worklist watcher can follow after projection semantics stabilize.

### 11. How should depth/fanout/call budgets compose with `flow.loop` budgets?

Recommendation:

- `flow.loop` continues to consume `loopIterations` per scheduling turn.
- `pamWorklist(...)` enforces structural limits in scheduler state and records outcomes in worklist lifecycle events.
- RLM profile continues durable `rlmCalls`, `rlmDepth`, and `rlmFanout` counters.
- Generic durable counters such as `worklistItems`, `worklistDepth`, and `worklistFanout` can be optional and added only if useful.

### 12. Should worklist terminal output replace `flow.loop` terminal output?

Recommendation: do not require this in phase 1.

Rationale:

- Existing `pamLoop(...)` already returns rich output to the caller while `flow.loop(...)` emits generic terminal output.
- Projections should rebuild from explicit `pam.worklist.*` events, enriched by metadata.
- For RLM compatibility, `runRlmWorkspace(...)` may use external terminal mode and emit its existing custom terminal output if necessary.

### 13. Should generic worklist expose durable services directly?

Recommendation: use `DurableWorklistService` internally in `pamWorklist(...)`, but prefer hooks over exposing unrelated durable services directly in generic options.

Rationale:

- Keeps generic code role-neutral and small.
- Lets RLM use existing services without imposing them on all worklist users.
- If hooks become repetitive, design a separate durable-effects helper later.

### 14. Should legacy `std.rlm.step` NodeRuns be preserved forever?

Recommendation: preserve during migration if needed, but do not make them part of generic worklist semantics.

Rationale:

- Generic worklist execution naturally maps to explicit `pam.worklist.*` lifecycle events plus `loop.iteration` scheduling-turn NodeRuns.
- Existing RLM topology/tests may rely on `std.rlm.step`.
- Temporary dual-node compatibility is safer than a hard break.
