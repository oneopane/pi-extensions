# 02 — Proposed architecture

## Recommendation

Implement `pamLoop(...)` as a public PAM SDK helper over `FlowRuntime.loop(...)`, with optional profile helpers for common loop styles. The core helper should be generic and typed; Ralph should become one profile/compatibility layer.

`pamLoop` should be a **trusted TypeScript orchestration API**, not a model-authored scripting surface. Users who want a reusable durable program should wrap it with `defineProgram(...)` or a small `definePamLoopProgram(...)` helper.

## Layering

```text
PAM SDK / userspace programs
  └─ pamLoop(...)                         generic typed loop helper
       ├─ optional adapters: runAgent, runFlow, runProgram
       ├─ optional profiles: Ralph-style, review-loop, batch/frontier
       └─ FlowRuntime.loop(...)           durable low-level loop primitive
            ├─ ProgramRun / NodeRun events
            ├─ loop iteration events
            ├─ budgets and flow graph snapshots
            └─ existing flow call/chain/parallel/thread/fork primitives
```

`pamLoop(...)` must not append its own replacement loop event stream. It should use `flow.loop(...)` for iteration boundaries and only add structured metadata, observations, and checkpoints through existing durable services exposed via the flow runtime.

## Core execution model

```mermaid
flowchart TD
  A[Loop input] --> B[Validate input schema]
  B --> C[initialState(input)]
  C --> D[Validate state schema]
  D --> E{flow.loop iteration}
  E --> F[next(state)]
  F -->|done| Z[finalize state/output]
  F -->|item| G[Validate work item]
  G --> H[map(item,state,input)]
  H --> I[Validate program input]
  I --> J[run agent/program/flow]
  J --> K[Validate program output]
  K --> L[reducer(state,item,result)]
  L --> M[Validate new state]
  M --> N[record observation/checkpoint metadata]
  N --> O{done?}
  O -->|no| E
  O -->|yes| Z
  E -->|max iterations reached| X[exhausted]
  E -->|budget/control failure| Y[blocked/paused/cancelled/failed]
```

## Proposed public API shape

Exact naming can be adjusted during implementation, but the RFC recommends these names because they are explicit and avoid overloading `flow.loop(...)`.

```ts
export type PamLoopStatus =
  | "succeeded"
  | "exhausted"
  | "failed"
  | "blocked"
  | "cancelled"
  | "paused"
  | "output_invalid"
  | "timeout";

export type PamLoopStepStatus =
  | "succeeded"
  | "failed"
  | "blocked"
  | "cancelled"
  | "output_invalid"
  | "timeout";

export type PamLoopNext<TWorkItem> =
  | { kind: "item"; item: TWorkItem; itemId?: string; summary?: string; metadata?: Json }
  | { kind: "done"; reason?: string; metadata?: Json };

export interface PamLoopProgramResult<TProgramOutput> {
  status: PamLoopStepStatus;
  output?: TProgramOutput;
  error?: { kind?: string; message: string; retryable?: boolean };
  invocationId?: string;
  runId?: string;
  taskId?: string;
  programRunId?: string;
  flowGraphRef?: string;
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
  raw?: unknown;
}

export interface PamLoopReduction<TState> {
  state: TState;
  done?: boolean;
  status?: PamLoopStatus;
  summary?: string;
  refs?: string[];
  artifactRefs?: string[];
  contextRefs?: string[];
  rawOutputRefs?: string[];
  metadata?: Json;
  checkpoint?:
    | boolean
    | { label?: string; stateRef?: string; metadata?: Json };
}

export interface PamLoopIterationRecord<
  TState,
  TWorkItem,
  TProgramInput,
  TProgramOutput
> {
  loopKind: "pamLoop";
  iteration: number;
  nodeRunId?: string;
  itemId?: string;
  item?: TWorkItem;
  programInput?: TProgramInput;
  result?: PamLoopProgramResult<TProgramOutput>;
  reduction?: Omit<PamLoopReduction<TState>, "state">;
  state?: TState;
  status: PamLoopStatus | PamLoopStepStatus;
  done: boolean;
  summary?: string;
  error?: string;
}

export interface PamLoopResult<TState, TOutput> {
  programRunId: string;
  status: PamLoopStatus;
  iterations: number;
  state: TState;
  output: TOutput;
  history: Array<PamLoopIterationRecord<TState, unknown, unknown, unknown>>;
  flowGraphRef?: string;
  checkpointIds: string[];
  observationIds: string[];
  error?: string;
}

export interface PamLoopOptions<
  TInput,
  TState,
  TWorkItem,
  TProgramInput,
  TProgramOutput,
  TOutput = TState
> {
  flow: FlowRuntime;
  input: TInput;
  maxIterations: number;

  schemas?: {
    input?: TypedSchema<TInput>;
    state?: TypedSchema<TState>;
    workItem?: TypedSchema<TWorkItem>;
    programInput?: TypedSchema<TProgramInput>;
    programOutput?: TypedSchema<TProgramOutput>;
    output?: TypedSchema<TOutput>;
  };

  initialState(ctx: PamLoopStartContext<TInput>): TState | Promise<TState>;

  next(ctx: PamLoopStateContext<TInput, TState>):
    PamLoopNext<TWorkItem> | Promise<PamLoopNext<TWorkItem>>;

  map(ctx: PamLoopMapContext<TInput, TState, TWorkItem>):
    TProgramInput | Promise<TProgramInput>;

  run(ctx: PamLoopRunContext<TInput, TState, TWorkItem, TProgramInput>):
    PamLoopProgramResult<TProgramOutput> | Promise<PamLoopProgramResult<TProgramOutput>>;

  reduce(ctx: PamLoopReduceContext<
    TInput,
    TState,
    TWorkItem,
    TProgramInput,
    TProgramOutput
  >): PamLoopReduction<TState> | TState | Promise<PamLoopReduction<TState> | TState>;

  until?(ctx: PamLoopStateContext<TInput, TState>): boolean | Promise<boolean>;
  finalize?(ctx: PamLoopStateContext<TInput, TState>): TOutput | Promise<TOutput>;

  checkpoint?: "none" | "each-iteration" | "on-change";
  observation?: "none" | "summary";
  snapshot?: "full" | "summary" | "none";
  label?: string;
}

export async function pamLoop<...>(options: PamLoopOptions<...>): Promise<PamLoopResult<TState, TOutput>>;
```

### Context objects

Context objects should carry the flow, input, iteration metadata, history, and node id from the underlying `flow.loop(...)` call.

```ts
export interface PamLoopBaseContext<TInput> {
  flow: FlowRuntime;
  input: TInput;
  programRunId: string;
  label?: string;
}

export interface PamLoopStateContext<TInput, TState>
  extends PamLoopBaseContext<TInput> {
  state: TState;
  iteration: number;
  history: ReadonlyArray<PamLoopIterationRecord<any, any, any, any>>;
  previous?: PamLoopIterationRecord<any, any, any, any>;
  nodeRunId?: string;
}
```

`nodeRunId` should come from an additive extension to `flow.loop(...)`'s iteration callback context.

## Relationship to `flow.loop(...)`

`pamLoop(...)` should delegate to `flow.loop(...)` like this:

```ts
let state = schemas.state.parse(await initialState(...));
const checkpoints: string[] = [];
const observations: string[] = [];

const loop = await flow.loop<PamLoopIterationRecord<...>>({
  maxIterations,
  body: async iter => {
    const next = await options.next({ state, iteration: iter.index, nodeRunId: iter.nodeRunId, ... });
    if (next.kind === "done") return terminalRecord("succeeded", iter, state, next.reason);

    const item = schemas.workItem.parse(next.item);
    const programInput = schemas.programInput.parse(await options.map(...));
    const result = await options.run(...);
    if (result.status === "succeeded") schemas.programOutput?.parse(result.output);

    const reduction = normalizeReduction(await options.reduce(...));
    state = schemas.state.parse(reduction.state);

    // Optional: record observation/checkpoint using iter.nodeRunId.
    return iterationRecord(...);
  },
  until: record => record.done || record.status !== "succeeded"
});
```

`flow.loop(...)` remains responsible for:

- node starts/completions;
- loop iteration events;
- loop budget accounting;
- flow graph snapshots;
- ProgramRun terminal status, unless the flow is explicitly program-bound with external terminal ownership.

`pamLoop(...)` is responsible for:

- typed boundary validation;
- state closure and reducer semantics;
- work item selection;
- mapping work item/state to program input;
- normalizing agent/program/flow execution result into `PamLoopProgramResult<T>`;
- recording optional iteration observations/checkpoints through flow-exposed existing durable primitives;
- final output validation.

## Required small extensions to `flow.loop(...)`

To build `pamLoop` directly on `flow.loop(...)` without losing current Ralph durability, implement these narrow extensions.

### 1. Export a richer loop iteration context

Current `LoopOptions<T>.body` receives `{ index, previous, history }`. Add `nodeRunId` and `nodeId` while preserving existing fields.

```ts
export interface LoopIterationContext<T> {
  index: number;
  nodeId: string;
  nodeRunId: string;
  previous?: T;
  history: T[];
}
```

This lets `pamLoop` tie observations and checkpoints to the durable loop iteration node.

### 2. Extend loop status propagation

Current `LoopResult<T>["status"]` omits `paused`, `output_invalid`, and `timeout`, while `FlowAggregateStatus` already includes `output_invalid`. Add a `FlowLoopStatus` union and let `flow.loop(...)` stop on any non-success terminal status surfaced by the iteration record.

This is important because schema validation failures in `pamLoop` should report as `output_invalid`, not generic `failed`, when possible.

### 3. Add flow-level observation and richer checkpoint helpers

Additive API:

```ts
export interface FlowCheckpointOptions {
  nodeRunId?: string;
  checkpointId?: string;
  stateRef?: string;
}

export interface FlowObservationOptions extends ObservationEnvelopeInput {
  nodeRunId?: string;
}

interface FlowRuntime {
  checkpoint(label?: string, metadata?: Json, options?: FlowCheckpointOptions): Promise<string>;
  observe(input: FlowObservationOptions): Promise<ObservationEnvelopeProjection>;
}
```

Implementation should use existing `DurableRuntimeControlService` and `DurableObservationService`; do not create a new observation/checkpoint store.

### 4. Add program-bound flow options

Trusted programs need a `FlowRuntime` that writes nodes into the same `ProgramRun` without duplicate start/completion events. Add internal/public-enough options to `createFlow(...)`:

```ts
interface CreateFlowOptions {
  programId?: string;
  programInput?: Json;
  parentProgramRunId?: string;
  terminalMode?: "auto" | "external";
}
```

Semantics:

- `programId` replaces the hard-coded `"flow"` value in `pam.program_run.started` when a flow is acting as a standard program or program-bound runtime.
- `programInput` is persisted in the `ProgramRun` start event for inspectability.
- `parentProgramRunId` preserves program hierarchy when one program runs another program as a child.
- `terminalMode: "auto"` keeps current behavior: flow primitives emit the ProgramRun terminal event.
- `terminalMode: "external"` lets the program runner own terminal events while flow primitives still record child `NodeRun`s under the same `ProgramRun`.

## Program integration

### Trusted TypeScript programs

Extend `TrustedProgramRunContext<TInput>` in `packages/pam/src/programs/types.ts` to include a typed `flow: FlowRuntime`.

Recommended runner behavior:

1. `runLoadedProgram(...)` creates a program-bound flow for trusted programs using the generated `programRunId`.
2. The trusted runner still validates input/output through existing schemas.
3. The trusted runner remains responsible for the outer terminal event, while `ctx.flow` records nodes in external-terminal mode.
4. A trusted program can call `pamLoop({ flow: ctx.flow, ... })` and inspect a single `programRun:<id>` containing the loop nodes.

This preserves the existing trusted-local code boundary while making typed program loops first-class.

### Standard programs

Standard behaviors already own their durable event stream through `standardRunner`. For migrated standard loops:

- `std.ralph.loop` should construct or receive a standard-program flow with `flowId: ctx.programRunId`, `programId: "std.ralph.loop"`, and `terminalMode: "auto"`.
- Its runner should call the Ralph profile over `pamLoop(...)`.
- The program output should preserve the current `RalphLikeLoopRunResult<TState>` compatibility shape until downstream tests/docs are migrated.

### Running another program per work item

The core `pamLoop(...)` `run` callback can execute any existing PAM primitive. Recommended helper adapters:

```ts
export function pamLoopAgentRunner<TIn, TOut>(
  agentId: string,
  options?: FlowCallOptions
): PamLoopRunner<TIn, TOut>;

export function pamLoopFlowRunner<TIn, TOut>(
  run: (ctx: PamLoopRunContext<any, any, any, TIn>) => Promise<TOut>
): PamLoopRunner<TIn, TOut>;

export function pamLoopProgramRunner<TIn, TOut>(
  programId: string,
  options?: { policy?: string; model?: string; childProgramRun?: boolean }
): PamLoopRunner<TIn, TOut>;
```

Implementation notes:

- `pamLoopAgentRunner(...)` should call `ctx.flow.call<TOut>(agentId, ctx.programInput, options).run()` and normalize `FlowCallResult<TOut>` into `PamLoopProgramResult<TOut>`.
- `pamLoopFlowRunner(...)` lets users run `ctx.flow.chain()`, `ctx.flow.parallel(...)`, `ctx.flow.thread(...)`, or any custom composition.
- `pamLoopProgramRunner(...)` should use existing program services when the design adds parent/child `ProgramRun` lineage to `RunProgramRequest`. Until then, this adapter can be a second-phase helper or require an explicit service context.

## Typed schemas

Use existing `TypedSchema` from `packages/pam/src/sdk/schema.ts`.

Recommendation:

- TypeScript generics provide authoring-time inference.
- Optional `TypedSchema` values provide runtime validation at every durable boundary.
- `normalizeSchema(...)`, `toJsonSchema(...)`, and existing Zod aliases should be reused.
- Schema failures should be reflected as `output_invalid` where the invalid boundary is an input/output contract, and as `failed` only for unexpected exceptions.

Validation boundaries:

1. `input` before `initialState`.
2. `state` after `initialState` and every reducer call.
3. `workItem` after `next` returns an item.
4. `programInput` after `map`.
5. `programOutput` after `run` succeeds.
6. final `output` after `finalize`.

## State, frontier, and reducer semantics

The core should not prescribe a single frontier representation. Instead:

- `TState` is the source of truth.
- `next(state)` chooses the next `TWorkItem` or returns `done`.
- `reduce(state, item, result)` is the only core state transition.
- Lists, queues, trees, DAGs, priority frontiers, and Ralph-style single-task iteration can all be modeled as typed state.

Profiles may provide conventions. For example, a batch/frontier profile can use:

```ts
interface QueueLoopState<TWorkItem, TUserState> {
  frontier: TWorkItem[];
  completed: TWorkItem[];
  failed: TWorkItem[];
  user: TUserState;
}
```

But that shape should not be required by `pamLoop(...)` itself.

## Observability model

`pamLoop` should record enough data to make existing object projections useful without creating a new UI system.

Minimum per-iteration durable data:

- `pam.flow.node_started` / `pam.flow.node_completed` from `flow.loop(...)`;
- `pam.loop.iteration_started` / `pam.loop.iteration_completed` from `flow.loop(...)`;
- iteration record containing `loopKind: "pamLoop"`, item id/summary, result status, reducer status, and optional state snapshot depending on `snapshot` mode;
- optional observation envelope summarizing the iteration;
- optional checkpoint carrying state/frontier metadata or a `stateRef`.

Recommended projection additions:

- `PamLoop status`
- `PamLoop work items`
- `PamLoop state checkpoints`
- `PamLoop observations`
- `PamLoop child calls/programs`
- `PamLoop budget summary`
- `PamLoop artifact refs`

Projection detection should use generic markers such as `loopKind: "pamLoop"`, `programId === "std.pam.loop"`, or node metadata—not `std.ralph.*` names.

## Ralph as a profile

Ralph-style behavior should be implemented as a profile over `pamLoop`, not a sibling core loop.

Compatibility mapping:

| Ralph concept | `pamLoop` representation |
|---|---|
| task title/artifact/checklist | loop input + profile state |
| iteration number | `flow.loop` iteration index |
| task step | `run` callback or profile runner |
| result state | reducer output `state` |
| `completed` flag | reducer `done: true` or `until` |
| reflection cadence | profile-generated reflection work item or reducer side effect |
| observations | `PamLoopReduction` refs/summary -> `flow.observe(...)` |
| checkpoints | profile default `checkpoint: "each-iteration"` |
| pause/cancel | inherited from `flow.loop(...)` and durable runtime control |

Recommended migration path:

1. Add `runPamLoop(...)`/`pamLoop(...)` and tests first.
2. Add a Ralph profile helper that reproduces `RunRalphLikeLoopOptions<TState>` behavior.
3. Change `std.ralph.loop` to call the Ralph profile.
4. Change `runRalphLikeLoop(...)` into a deprecated compatibility wrapper over the profile after behavior parity tests pass.
5. Update docs to advertise `pamLoop(...)` as preferred and Ralph as a profile.

## Alternatives considered

### Alternative A — build `pamLoop` on `flow.loop(...)`

Accepted. This uses the durable primitive already present in PAM and makes the typed abstraction composable with `flow.call`, `chain`, `parallel`, `thread`, `forkFrom`, budgets, graphs, and ProgramRun projections.

### Alternative B — build on `runRalphLikeLoop(...)`

Rejected. It would preserve explicit state updates, observations, and checkpoints, but it would keep Ralph-specific names and manual durable event plumbing at the core.

### Alternative C — add a new scheduler/runtime subsystem

Rejected. PAM already has durable programs, flow primitives, control services, and projections. A new scheduler would duplicate abstractions and increase durable compatibility risk.

### Alternative D — make `pamLoop` a `FlowRuntime` method only

Rejected for the MVP. A method such as `flow.pamLoop(...)` is convenient, but a standalone SDK helper keeps the low-level `FlowRuntime` surface smaller and allows profiles/helper factories to live in `std`/SDK without making every profile a runtime primitive. A method alias can be considered after the helper stabilizes.

### Alternative E — generic built-in `std.pam.loop` as the primary API

Deferred. A truly generic loop requires trusted callbacks for `next`, `map`, `run`, and `reduce`; these cannot be represented as safe JSON program input. Reusable loops should be trusted TypeScript programs that call `pamLoop(...)`. Built-in JSON-configured loop programs can be added later for constrained profiles such as “call this agent over this queue”.

## Non-goals

- No standalone Ralph clone.
- No dependency on the external Ralph extension.
- No new durable object type beyond existing `ProgramRun`/`NodeRun`/checkpoint/observation/context/session projections.
- No full live JavaScript continuation/resume in the MVP.
- No custom TUI surface beyond existing projection sections.
- No model-authored arbitrary reducer code execution.
