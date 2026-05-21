# Decision log

## Confirmed decisions from prior discussion and this RFC

### Decision 1 — Factor RLM into generic scheduling plus RLM semantics

RLM workspace behavior should be split into:

1. generic durable dynamic work scheduling; and
2. RLM-specific semantics.

Rationale: current RLM fuses a reusable frontier scheduler with RLM prompt/context/session behavior.

### Decision 2 — Add a generic worklist/frontier abstraction

Use `worklist` as the preferred name. Expose `pamWorklist(...)` at the typed combinator layer and add an explicit durable worklist/frontier lifecycle primitive beneath it.

Rationale: “worklist” covers BFS, DFS, decomposition, crawlers, search, and map-expand-reduce shapes better than a primitive named “recursive”.

### Decision 3 — Do not add `flow.recursive(...)`

Rejected because it suggests call-stack recursion.

PAM needs durable frontier expansion, checkpoints, budgets, pause/cancel boundaries, and projections.

### Decision 4 — Implement explicit primitive first, then typed composition

Add an explicit durable frontier primitive first, likely `DurableWorklistService` with `pam.worklist.*` lifecycle events. Then implement `pamWorklist(...)` as composition of that primitive with `pamLoop(...)` / `flow.loop(...)` as the repeated-turn driver.

Rationale: this keeps the frontier visible and projectable as a first-class durable concept while still reusing the proven loop driver.

### Decision 5 — Make RLM a profile over `pamWorklist(...)`

`runRlmWorkspace(...)` should remain the compatibility API, but internally delegate generic frontier scheduling to `pamWorklist(...)`.

Rationale: aligns RLM with Ralph’s profile structure.

### Decision 6 — Project from explicit durable worklist events

Worklist topology should be rebuilt from explicit `pam.worklist.*` lifecycle events. Observations and `metadata.pamWorklist` may enrich or provide compatibility fallback, but they should not be the canonical source of topology.

Rationale: this follows existing `buildDurableExecutionIndex(...)` patterns and avoids hiding the frontier inside observation metadata.

### Decision 7 — Defer `flow.worklist(...)`

Do not add `FlowRuntime.worklist(...)` in phase 1.

Rationale: avoid `flow.ts` / `src/std/**` layering cycles and keep phase 1 focused on the explicit durable primitive plus typed combinator semantics.

### Decision 8 — Defer Flow IR `worklist`

Do not add Flow IR `worklist` in phase 1.

Rationale: dynamic frontier IR requires additional dataflow, callback, schema, and policy design.

## Rejected alternatives

### Alternative — Keep RLM as a bespoke kernel-level loop

Rejected/disfavored.

Reason: preserves duplication and keeps generic scheduling fused with RLM semantics.

### Alternative — Store a mutable work tree

Rejected.

Reason: durable PAM projections are event-derived. A mutable tree would introduce a second source of truth; observation metadata alone would also make the frontier too implicit.

### Alternative — Use only `parallel`, `map`, or `reduce`

Rejected.

Reason: RLM dynamically changes the future frontier based on each item result. Static map/reduce does not capture that behavior.

### Alternative — Broad FlowRuntime/Flow IR rewrite first

Rejected for phase 1.

Reason: higher risk and unnecessary to prove the abstraction.

## Recommendations added by this RFC

### Recommendation A — Keep the durable frontier primitive role-neutral

`DurableWorklistService` should only know about worklist IDs, item IDs, parent/child relationships, lifecycle status, node IDs, refs, and metadata. It should not know about RLM prompts, sessions, context policy, or model calls.

### Recommendation B — Use hooks for profile-specific durable side effects

`pamWorklist(...)` should expose hooks such as `beforeItem`, `afterItem`, and `onSkip` so RLM can keep context/session/budget semantics outside generic scheduling.

### Recommendation C — Lifecycle events plus dual metadata during RLM migration

RLM should emit explicit `pam.worklist.*` lifecycle events and RLM observations should include both:

- `metadata.rlmWorkspace` for compatibility; and
- `metadata.pamWorklist` for generic enrichment/fallback.

### Recommendation D — Consider temporary dual NodeRuns for RLM

If existing topology/tests require `std.rlm.step`, RLM can temporarily emit a child logical `std.rlm.step` NodeRun under the generic `loop.iteration` scheduling-turn node and cross-reference it from worklist lifecycle payloads/metadata.

This should remain an RLM compatibility behavior, not a generic worklist requirement.

### Recommendation E — Keep phase 1 sequential

Parallel worklist execution should be deferred.

Rationale: sequential FIFO is enough for current RLM and is easier to make durable, inspectable, and cancellation-safe.

### Recommendation F — Separate `maxItems` from `maxTurns`

`maxItems` should count executed item runs. `maxTurns` should bound scheduler dequeues, including skipped items.

Rationale: RLM `maxCalls` counts processed calls, while the underlying loop iteration budget counts scheduler turns.
