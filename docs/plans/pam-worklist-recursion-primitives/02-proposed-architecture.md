# 02 — Proposed architecture

## Design goal

Introduce an explicit durable worklist/frontier primitive and a generic `pamWorklist(...)` combinator that can express RLM-style recursive/decomposition work without making “recursive” a core primitive.

The core missing behavior is **durable dynamic work generation with an event-sourced frontier**:

- a work item is enqueued into a durable frontier;
- a loop driver selects and starts/claims one item at a durable boundary;
- the item is executed;
- its result may complete/fail/skip the item and enqueue child work items;
- the future frontier changes based on explicit durable lifecycle events;
- budgets, checkpoints, observations, context handles, session bindings, pause/cancel, and projections remain durable and inspectable.

A durable frontier is the event-sourced set of pending/runnable work items. It is not just an in-memory queue and should not be inferred only from observation metadata.

## Recommended abstraction tower

```text
Kernel primitives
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
  pamLoop
  pamWorklist = durable frontier primitive + loop driver + typed scheduler

Profiles
  Ralph loop = pamLoop profile
  RLM workspace = pamWorklist profile
```

Phase 1 should add the explicit durable frontier primitive first, then add `pamWorklist(...)` as a typed combinator that composes that primitive with `pamLoop(...)` / `flow.loop(...)`. `flow.worklist(...)` and Flow IR `worklist` should be treated as later conveniences, not prerequisites.

## Mental model

```mermaid
graph TD
  A[Seed root item(s)] --> B[Durable frontier events]
  B -->|select next pending| C[Start/claim item event]
  C --> D[map item to program input]
  D --> E[run item work]
  E --> F[complete/fail/skip item event]
  F --> G[enqueue child item events]
  G --> H[reduce accumulator]
  H --> I{stop?}
  I -->|frontier empty| J[succeeded]
  I -->|failure fail-fast| K[failed]
  I -->|limits with frontier remaining| L[exhausted]
  I -->|more work| B
```

The abstraction is an event-sourced frontier lifecycle plus a scheduler loop, not recursive function calls.

## Phase-1 recommendation

Add two layers:

```text
packages/pam/src/kernel/runtime/worklist.ts   # explicit durable frontier primitive
packages/pam/src/std/pamWorklist.ts           # typed combinator/profile layer
```

The kernel/runtime primitive should export a service and projection types such as:

- `DurableWorklistService`;
- `WorklistProjection`;
- `WorklistItemProjection`;
- lifecycle input types for create/enqueue/start/complete/fail/skip.

The typed standard module should export:

- `pamWorklist(...)`;
- `projectPamWorklist(...)` as a convenience wrapper over the durable projection;
- public types for worklist options, item metadata, iteration records, run results, projections, statuses, strategy, and hooks.

The implementation should be sequential in phase 1 and compose:

```text
DurableWorklistService lifecycle events
  + pamLoop/flow.loop repeated-turn driver
  + typed map/run/expand/reduce callbacks
```

Parallel worklist processing should wait until after single-item semantics and projections are stable.

## Explicit durable frontier primitive

Add a kernel/runtime service that records worklist topology as first-class durable events. This primitive is deliberately smaller than `pamWorklist(...)`: it does not know about typed mapping, RLM prompts, model calls, reducers, or selection strategy beyond durable status fields.

Recommended event family:

```text
pam.worklist.created
pam.worklist.item_enqueued
pam.worklist.item_started
pam.worklist.item_completed
pam.worklist.item_failed
pam.worklist.item_skipped
```

Candidate service surface:

```ts
export interface WorklistLifecycleBase {
  worklistId: string;
  nodeRunId?: string;
  metadata?: Json;
  eventId?: string;
  timestamp?: string;
}

export interface CreateWorklistInput extends WorklistLifecycleBase {
  label?: string;
  strategy?: "fifo" | "lifo" | "priority" | string;
  profile?: string;
}

export interface EnqueueWorklistItemInput extends WorklistLifecycleBase {
  itemId: string;
  parentItemId?: string;
  depth: number;
  ordinal: number;
  summary?: string;
  payload?: Json;
  priority?: number;
}

export interface StartWorklistItemInput extends WorklistLifecycleBase {
  itemId: string;
  contextHandleId?: string;
  sessionBindingId?: string;
}

export interface CompleteWorklistItemInput extends WorklistLifecycleBase {
  itemId: string;
  childItemIds?: string[];
  summary?: string;
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
}

export interface FailWorklistItemInput extends WorklistLifecycleBase {
  itemId: string;
  error: string;
}

export interface SkipWorklistItemInput extends WorklistLifecycleBase {
  itemId: string;
  reason: string;
}

export class DurableWorklistService {
  createWorklist(programRunId: string, input: CreateWorklistInput): Promise<void>;
  enqueueItem(programRunId: string, input: EnqueueWorklistItemInput): Promise<void>;
  startItem(programRunId: string, input: StartWorklistItemInput): Promise<void>;
  completeItem(programRunId: string, input: CompleteWorklistItemInput): Promise<void>;
  failItem(programRunId: string, input: FailWorklistItemInput): Promise<void>;
  skipItem(programRunId: string, input: SkipWorklistItemInput): Promise<void>;
}
```

Projection rules for these events:

- `item_enqueued` creates/updates a pending item.
- `item_started` marks it running and attaches the current `nodeRunId`, context handle, and session binding if known.
- `item_completed` marks it completed and stores child IDs and refs.
- `item_failed` marks it failed.
- `item_skipped` marks it skipped.
- The current frontier is all latest-state items whose status is `pending` or `running`, depending on caller view.

The durable frontier primitive should be exported through `packages/pam/src/kernel/runtime/index.ts` and included in `buildDurableExecutionIndex(...)` projections. `metadata.pamWorklist` may still be emitted on observations and loop records, but it is enrichment/profile metadata, not the canonical source of worklist topology.

## Candidate typed combinator public types

The exact names can be refined during implementation, but the shape below is intended to be directly implementable on top of the explicit primitive.

```ts
export type PamWorklistStatus =
  | "succeeded"
  | "exhausted"
  | "failed"
  | "blocked"
  | "cancelled"
  | "paused"
  | "output_invalid"
  | "timeout";

export type PamWorklistItemStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "skipped"
  | "blocked"
  | "cancelled"
  | "paused"
  | "output_invalid"
  | "timeout";

export type PamWorklistStrategy = "fifo" | "lifo";

export interface PamWorklistSeed<TItem> {
  itemId?: string;
  parentItemId?: string;
  depth?: number;
  ordinal?: number;
  item: TItem;
  summary?: string;
  priority?: number;
  metadata?: Json;
}

export interface PamWorklistItem<TItem> {
  worklistId: string;
  itemId: string;
  parentItemId?: string;
  depth: number;
  ordinal: number;
  status: PamWorklistItemStatus;
  item: TItem;
  summary?: string;
  priority?: number;
  nodeRunId?: string;
  contextHandleId?: string;
  sessionBindingId?: string;
  childItemIds?: string[];
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
  error?: string;
  metadata?: Json;
}

export interface PamWorklistExpansion<TItem> {
  children?: Array<PamWorklistSeed<TItem>>;
  status?: PamWorklistItemStatus;
  summary?: string;
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
  metadata?: Json;
  checkpoint?: boolean | { label?: string; stateRef?: string; metadata?: Json };
}

export interface PamWorklistAccumulatorReduction<TAccumulator> {
  accumulator: TAccumulator;
  done?: boolean;
  status?: PamWorklistStatus;
  summary?: string;
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
  metadata?: Json;
}
```

### Context types

```ts
export interface PamWorklistBaseContext<TInput, TAccumulator, TItem> {
  flow: FlowRuntime;
  input: TInput;
  programRunId: string;
  worklistId: string;
  accumulator: TAccumulator;
  frontier: ReadonlyArray<PamWorklistItem<TItem>>;
  completed: ReadonlyArray<PamWorklistItem<TItem>>;
  failed: ReadonlyArray<PamWorklistItem<TItem>>;
  skipped: ReadonlyArray<PamWorklistItem<TItem>>;
}

export interface PamWorklistItemContext<TInput, TAccumulator, TItem>
  extends PamWorklistBaseContext<TInput, TAccumulator, TItem> {
  iteration: number;
  nodeId?: string;
  nodeRunId?: string;
  item: PamWorklistItem<TItem>;
}

export interface PamWorklistRunContext<TInput, TAccumulator, TItem, TProgramInput>
  extends PamWorklistItemContext<TInput, TAccumulator, TItem> {
  programInput: TProgramInput;
}

export interface PamWorklistExpandContext<TInput, TAccumulator, TItem, TProgramInput, TProgramOutput>
  extends PamWorklistRunContext<TInput, TAccumulator, TItem, TProgramInput> {
  result: PamLoopProgramResult<TProgramOutput>;
}
```

### Options

```ts
export interface PamWorklistOptions<
  TInput,
  TAccumulator,
  TItem,
  TProgramInput,
  TProgramOutput,
  TOutput = TAccumulator
> {
  flow: FlowRuntime;
  input: TInput;
  worklistId?: string;
  label?: string;

  // Structural limits. `maxItems` counts items whose `run` executes.
  // `maxTurns` is a safety bound for dequeue turns including skipped items.
  maxItems: number;
  maxTurns?: number;
  maxDepth?: number;
  maxFanout?: number;
  strategy?: PamWorklistStrategy;
  failureMode?: "fail-fast" | "continue";
  depthLimitMode?: "skip" | "drop" | "fail";

  schemas?: {
    input?: TypedSchema<TInput>;
    accumulator?: TypedSchema<TAccumulator>;
    item?: TypedSchema<TItem>;
    programInput?: TypedSchema<TProgramInput>;
    programOutput?: TypedSchema<TProgramOutput>;
    output?: TypedSchema<TOutput>;
  };

  initialAccumulator(ctx: { flow: FlowRuntime; input: TInput; programRunId: string; worklistId: string }):
    TAccumulator | Promise<TAccumulator>;

  seed(ctx: { flow: FlowRuntime; input: TInput; accumulator: TAccumulator; programRunId: string; worklistId: string }):
    PamWorklistSeed<TItem> | Array<PamWorklistSeed<TItem>> | Promise<PamWorklistSeed<TItem> | Array<PamWorklistSeed<TItem>>>;

  map(ctx: PamWorklistItemContext<TInput, TAccumulator, TItem>):
    TProgramInput | Promise<TProgramInput>;

  run(ctx: PamWorklistRunContext<TInput, TAccumulator, TItem, TProgramInput>):
    PamLoopProgramResult<TProgramOutput> | Promise<PamLoopProgramResult<TProgramOutput>>;

  expand(ctx: PamWorklistExpandContext<TInput, TAccumulator, TItem, TProgramInput, TProgramOutput>):
    PamWorklistExpansion<TItem> | Promise<PamWorklistExpansion<TItem>>;

  reduce?(ctx: PamWorklistExpandContext<TInput, TAccumulator, TItem, TProgramInput, TProgramOutput> & {
    expansion: PamWorklistExpansion<TItem>;
    children: Array<PamWorklistItem<TItem>>;
  }): PamWorklistAccumulatorReduction<TAccumulator> | TAccumulator | Promise<PamWorklistAccumulatorReduction<TAccumulator> | TAccumulator>;

  finalize?(ctx: PamWorklistBaseContext<TInput, TAccumulator, TItem>):
    TOutput | Promise<TOutput>;

  checkpoint?: "none" | "each-item" | "on-change";
  observation?: "none" | "summary";
  snapshot?: "full" | "summary" | "none";

  id?: {
    rootItemId?: string | ((index: number, seed: PamWorklistSeed<TItem>) => string);
    childItemId?: (ctx: { parent: PamWorklistItem<TItem>; child: PamWorklistSeed<TItem>; index: number; ordinal: number }) => string;
  };

  hooks?: PamWorklistHooks<TInput, TAccumulator, TItem, TProgramInput, TProgramOutput>;
}
```

### Hooks

Hooks are the escape hatch profiles need for durable context/session/budget side effects without putting RLM semantics into generic scheduling.

```ts
export interface PamWorklistHooks<TInput, TAccumulator, TItem, TProgramInput, TProgramOutput> {
  beforeItem?(ctx: PamWorklistItemContext<TInput, TAccumulator, TItem>):
    Promise<Partial<Pick<PamWorklistItem<TItem>, "contextHandleId" | "sessionBindingId" | "refs" | "metadata">> | void>;

  afterItem?(ctx: PamWorklistExpandContext<TInput, TAccumulator, TItem, TProgramInput, TProgramOutput> & {
    expansion: PamWorklistExpansion<TItem>;
    children: Array<PamWorklistItem<TItem>>;
    finalItem: PamWorklistItem<TItem>;
  }): Promise<void> | void;

  onSkip?(ctx: PamWorklistItemContext<TInput, TAccumulator, TItem> & { reason: string }): Promise<void> | void;
}
```

RLM can use these hooks to allocate/consume `rlm*` budgets, create context handles, bind child sessions, and emit legacy-compatible RLM observations. The generic worklist core remains role-neutral.

## Candidate iteration record

```ts
export interface PamWorklistIterationRecord<TAccumulator, TItem, TProgramInput, TProgramOutput> {
  loopKind: "pamWorklist";
  worklistId: string;
  iteration: number;
  nodeId?: string;
  nodeRunId?: string;
  itemId: string;
  parentItemId?: string;
  depth: number;
  ordinal: number;
  status: PamWorklistItemStatus | PamWorklistStatus;
  done: boolean;
  item?: TItem;
  itemSummary?: string;
  programInput?: TProgramInput;
  result?: PamLoopProgramResult<TProgramOutput>;
  childItemIds?: string[];
  frontierSizeBefore: number;
  frontierSizeAfter: number;
  processedCount: number;
  skippedCount: number;
  failedCount: number;
  accumulator?: TAccumulator;
  contextHandleId?: string;
  sessionBindingId?: string;
  summary?: string;
  error?: string;
  metadata?: Json;
}
```

Implementation note: because `pamWorklist(...)` uses `pamLoop(...)` as its repeated-turn driver, the raw underlying `pam.loop.iteration_completed` output will still be a `PamLoopIterationRecord` unless `pamLoop` is generalized later. `pamWorklist(...)` should return its own `PamWorklistIterationRecord[]` by mapping the underlying history. Canonical item topology/status should come from explicit `pam.worklist.*` lifecycle events; loop-record metadata should only cross-reference and enrich those events.

## Standard lifecycle payload and metadata

Standardize generic worklist lifecycle payloads in `pam.worklist.*` events. Also standardize optional enrichment metadata under `metadata.pamWorklist` for observations, loop records, and profile compatibility.

```ts
export interface PamWorklistMetadata {
  version: 1;
  worklistId: string;
  itemId: string;
  parentItemId?: string;
  depth: number;
  ordinal: number;
  status: PamWorklistItemStatus;
  nodeRunId?: string;
  contextHandleId?: string;
  sessionBindingId?: string;
  childItemIds?: string[];
  strategy?: PamWorklistStrategy;
  phase?: "frontier" | "running" | "completed" | "failed" | "skipped";
  profile?: string;
  profileNodeRunId?: string;
  summary?: string;
  metadata?: Json;
}
```

This shape should appear in canonical lifecycle event payloads and may also appear as enrichment metadata on:

- `PamLoopIterationRecord.metadata.pamWorklist` in the underlying loop output;
- summary observations emitted by `pamWorklist(...)` when `observation: "summary"`;
- profile observations emitted by RLM, alongside `metadata.rlmWorkspace`.

Projection should prefer explicit `pam.worklist.*` events over observation metadata whenever both are present.

## Projection model

Add a generic projection helper:

```ts
export interface PamWorklistProjection<TItem = unknown> {
  worklistId: string;
  programRunId: string;
  status?: string;
  frontier: Array<PamWorklistItem<TItem>>;
  running: Array<PamWorklistItem<TItem>>;
  completed: Array<PamWorklistItem<TItem>>;
  failed: Array<PamWorklistItem<TItem>>;
  skipped: Array<PamWorklistItem<TItem>>;
  observations: string[];
  rootItemIds: string[];
  itemsById: Record<string, PamWorklistItem<TItem>>;
}

export function projectPamWorklist<TItem = unknown>(
  index: DurableExecutionIndex,
  worklistId: string,
  programRunId?: string
): PamWorklistProjection<TItem>;
```

Projection rules:

1. Scan explicit `pam.worklist.*` events for canonical item lifecycle state.
2. Use observations and loop records with `metadata.pamWorklist` only as enrichment or compatibility fallback.
3. Prefer the latest status transition by timestamp/event order.
4. Derive parent/child topology from `parentItemId` and `childItemIds` in lifecycle events.
5. Join context handles and session bindings by `nodeRunId` when IDs are absent in lifecycle payloads.
6. Do not store a mutable tree as source of truth.

## How `pamWorklist(...)` composes the primitive and `pamLoop(...)`

Phase-1 lowering:

```text
pamWorklist options
  -> DurableWorklistService.createWorklist(...)
  -> enqueue seed items as pam.worklist.item_enqueued events
  -> pamLoop({
       initialState: rebuild/hold scheduler view from durable frontier + accumulator,
       next: select one pending item from the durable frontier view or done,
       map: validate/map item to program input,
       run: DurableWorklistService.startItem(...), hooks.beforeItem, run user item,
       reduce: expand children, clamp fanout, enforce depth/call limits,
               DurableWorklistService.completeItem/failItem/skipItem(...),
               enqueue child item events,
               update accumulator, call optional accumulator reducer,
       finalize: return typed output
     })
```

The in-memory reducer state is a scheduler cache and accumulator, not the canonical topology. The canonical frontier/topology/status is the `pam.worklist.*` event stream.

Default semantics:

- Strategy: FIFO.
- `maxItems`: maximum number of non-skipped item `run(...)` calls.
- `maxTurns`: maximum dequeue/scheduling turns, including skipped items. If omitted, derive a conservative bound from `maxItems` and `maxFanout`; implementations should require an explicit `maxTurns` when bounds are not finite.
- `maxDepth`: items deeper than this are skipped by default (`depthLimitMode: "skip"`).
- `maxFanout`: child items beyond this per-item limit are not enqueued and should be recorded in lifecycle metadata as truncated.
- Failure mode: fail-fast by default.
- Status:
  - `succeeded` when frontier is empty and no fail-fast failure occurred;
  - `exhausted` when an item/turn limit stops scheduling while frontier remains;
  - failure/control statuses propagate from `pamLoop(...)` / `flow.loop(...)`.

## RLM mapping onto `pamWorklist(...)`

Current RLM concept | Generic worklist concept
---|---
`workspaceId` | `worklistId` plus `profile: "rlm"`
`RlmWorkItem.prompt/payload` | worklist item payload `{ prompt, payload }`
`root` | initial seed item ID
`${parent}.${index + 1}` | RLM profile child ID factory
FIFO queue | default `strategy: "fifo"`
`maxCalls` | `maxItems`
`maxDepth` | `maxDepth`, `depthLimitMode: "skip"`
`maxFanout` | `maxFanout`
`RlmStepInput` | worklist `run` context adapted to RLM shape
`RlmStepResult.childItems` | `PamWorklistExpansion.children`
RLM observations | profile `afterItem` / `onSkip` observations with dual metadata
fresh child sessions | profile `beforeItem` hook using `DurableSessionContextService`
context handles | profile `beforeItem` hook using `DurableSessionContextService`
`rlmCalls`, `rlmDepth`, `rlmFanout` | profile budget counters via `DurableBudgetService`
`projectRlmWorkspace(...)` | compatibility projection over `projectPamWorklist(...)` plus legacy metadata support

### RLM profile sketch

```ts
await pamWorklist({
  flow,
  input: { task: options.task, rootPayload: options.rootPayload },
  worklistId: workspaceId,
  maxItems: maxCalls,
  maxDepth,
  maxFanout,
  strategy: "fifo",
  failureMode: "fail-fast",
  initialAccumulator: () => ({ processed: 0 }),
  seed: ({ input }) => ({ itemId: "root", depth: 0, item: { prompt: input.task, payload: input.rootPayload } }),
  id: { childItemId: ({ parent, index }) => `${parent.itemId}.${index + 1}` },
  map: ({ item }) => ({ prompt: item.item.prompt, payload: item.item.payload }),
  run: ({ item }) => options.step({ workspaceId, programRunId, item: toRlmWorkItem(item), contextHandleId: item.contextHandleId! }),
  expand: ({ result }) => ({
    summary: result.output?.summary,
    refs: result.output?.refs,
    artifactRefs: result.output?.artifactRefs,
    contextRefs: result.output?.contextRefs,
    rawOutputRefs: result.output?.rawOutputRefs,
    children: result.output?.childItems?.map(child => ({ item: child, summary: child.prompt }))
  }),
  hooks: rlmHooks
});
```

## Preserving existing RLM behavior

The refactor should preserve:

- API names and TypeScript shapes for `runRlmWorkspace(...)`, `projectRlmWorkspace(...)`, `RlmWorkItem`, `RlmStepInput`, `RlmStepResult`, `RunRlmWorkspaceOptions`, and result/projection types.
- Item IDs: root remains `root`; child IDs remain `${parent}.${index + 1}` unless callers later opt into a custom factory.
- Parent IDs and depth values.
- FIFO semantics.
- `maxCalls`, `maxDepth`, and `maxFanout` behavior.
- Context handle ID shape, unless explicitly changed in a later migration:
  - current: `${programRunId}:rlm:context:${itemId}`.
- Session binding ID shape:
  - current: `${programRunId}:rlm:${itemId}:session`.
- Fresh child session selection by default through `defaultRlmChildSessionSelection(options.agentId)`.
- RLM budget counter names `rlmCalls`, `rlmDepth`, `rlmFanout`, plus context-read counters.
- Frontier/completed/failed/skipped observation IDs as much as practical:
  - `${programRunId}:rlm:${itemId}:frontier`;
  - `${programRunId}:rlm:${itemId}:completed`;
  - `${programRunId}:rlm:${itemId}:failed`;
  - `${programRunId}:rlm:${itemId}:skipped`.
- `metadata.rlmWorkspace` for compatibility, while also emitting canonical `pam.worklist.*` lifecycle events and adding `metadata.pamWorklist` enrichment.

### NodeRun compatibility

Today RLM emits `std.rlm.step` NodeRuns directly. A `pamWorklist(...)` composed from the durable frontier primitive plus `pamLoop(...)` naturally uses `loop.iteration` NodeRuns as scheduling-turn boundaries and `pam.worklist.item_started/completed/...` events as canonical item lifecycle boundaries.

Recommended migration path:

1. Treat the `loop.iteration` `nodeRunId` as the scheduling-turn node and record it on the corresponding `pam.worklist.item_started` event.
2. For `runRlmWorkspace(...)` compatibility, temporarily allow the RLM profile to emit a child logical `std.rlm.step` NodeRun under the loop iteration node, with the worklist lifecycle payload or metadata pointing to it as `profileNodeRunId`.
3. Update projections to prefer explicit `pam.worklist.*` events, but continue recognizing legacy `metadata.rlmWorkspace` and `std.rlm.step` nodes.
4. After compatibility tests and UI projections have migrated, decide whether dual `std.rlm.step` child nodes remain valuable or should be deprecated in favor of generic worklist lifecycle events plus `loop.iteration` turn nodes.

This preserves existing topology expectations during migration without making `std.rlm.step` part of the generic scheduler.

## Budget model

Phase 1 should separate structural limits from durable budget counters:

- Structural limits (`maxItems`, `maxTurns`, `maxDepth`, `maxFanout`) are enforced by `pamWorklist(...)` state transitions and reflected in worklist lifecycle events.
- Underlying `flow.loop(...)` continues to consume `loopIterations` budget per scheduling turn.
- Generic worklist may consume `worklistItems`, `worklistDepth`, and `worklistFanout` counters through `DurableWorklistService` integration or explicit hooks if those counters are useful; this should be event-based and not require new budget tables.
- RLM profile must continue consuming `rlmCalls`, `rlmDepth`, and `rlmFanout` to preserve compatibility.

Do not add new persisted budget tables.

## Context/session model

`FlowRuntime` currently exposes `observe(...)` and `checkpoint(...)`, but not public context-handle or session-binding helpers. Therefore:

- `pamWorklist(...)` should remain generic and not force context/session behavior.
- Profiles such as RLM should use hooks and existing kernel services to create context handles and select sessions.
- A later `FlowRuntime.context(...)`, `flow.session(...)`, or `flow.budget(...)` API can be considered separately if multiple standard behaviors need it.

## Should phase 1 expose `flow.worklist(...)`?

Recommendation: **No**.

Reasons:

- The explicit `DurableWorklistService` plus `pamWorklist(...)` can prove semantics without changing `FlowRuntime`.
- `flow.ts` currently defines lower-level runtime primitives and `src/std/**` imports from `flow.ts`; adding `flow.worklist(...)` as a wrapper around `pamWorklist(...)` would risk layering/circular imports.
- A native `FlowRuntime.worklist(...)` should only be added if the queue scheduler is factored into a lower-level module or implemented directly in `flow.ts`.
- Worklist API generics/schemas are better explored at the typed combinator layer first, while the lower durable lifecycle remains small and reusable.

Phase-2 option:

```ts
flow.worklist({
  maxItems,
  maxDepth,
  maxFanout,
  seed,
  body,
  expand,
  strategy
});
```

If added later, it should be a convenience over the same semantics, not a second scheduler.

## Should phase 1 add Flow IR `worklist`?

Recommendation: **No; defer**.

Reasons:

- Flow IR currently has `map`, `reduce`, and `loop`, but dynamic frontier expansion needs additional callback/dataflow contracts.
- The executor would need `resolveWorklistSeeds(...)`, `resolveWorklistChildren(...)`, and policy bounds.
- Dataflow validation for generated/model-authored child items should be designed after the durable lifecycle primitive and typed `pamWorklist(...)` schemas stabilize.

Future candidate shape:

```ts
export interface WorklistNode extends FlowNodeBase {
  kind: "worklist";
  seedRef?: string;
  body: FlowNode;
  expandRef?: string;
  maxItems?: number;
  maxDepth?: number;
  maxFanout?: number;
  strategy?: "fifo" | "lifo" | "priority";
}
```

Future `FlowIrPolicy` additions:

```ts
maxWorklistItems?: number;
maxWorklistDepth?: number;
maxWorklistFanout?: number;
```

## Rejected alternatives

### `flow.recursive(...)`

Rejected. It suggests JavaScript or call-stack recursion. PAM needs durable dynamic frontier expansion, safe checkpoints, budgets, pause/cancel, and projections.

### Keep RLM bespoke

Disfavored. It keeps generic frontier scheduling fused with RLM-specific context/session semantics and makes RLM unlike Ralph, which is already a profile over `pamLoop(...)`.

### Store a mutable tree as source of truth

Rejected. Existing durable projections are rebuilt from event logs. Worklist topology should follow the same event/projection approach through explicit `pam.worklist.*` lifecycle events, with metadata as enrichment rather than the source of truth.

### Model RLM with only `parallel`, `map`, or `reduce`

Insufficient. RLM is not only batch map/reduce; each item result changes the future frontier.

### Rewrite FlowRuntime/Flow IR first

Disfavored for phase 1. It increases risk before the abstraction is proven at the typed combinator layer.
