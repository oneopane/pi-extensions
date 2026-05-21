# 01 — Context and existing system

## Repository and package context

Confirmed repository root: `/Users/oneopane/Documents/code/pi-extensions`.

`docs/plans/` exists and no existing `docs/plans/pam-loop/` directory was present before this RFC package was created. The chosen output directory is therefore:

```text
docs/plans/pam-loop/
```

PAM is the package that owns durable orchestration in this repository. Repository guidance in `AGENTS.md` and `packages/pam/AGENTS.md` establishes that:

- PAM owns typed agents, flows, policies, runs, manifests, durable events, `ProgramRun`/`NodeRun`, and orchestration.
- Generic feedback remains in Improvement Kit, not PAM.
- `shared` remains headless.
- PAM storage/runtime changes must preserve durable compatibility.
- Runtime state and UI are projection-driven; TUI state must not become runtime state.

## Existing loop-related primitives

### `flow.loop(...)` is the correct substrate

`packages/pam/src/flow.ts` defines the existing low-level flow API:

- `FlowRuntime`
- `LoopOptions<T>`
- `LoopResult<T>`
- `createFlow(...)`
- `FlowRuntimeImpl.loop(...)`

Current `LoopOptions<T>` is intentionally small:

```ts
export interface LoopOptions<T> {
  maxIterations: number;
  body: (iteration: { index: number; previous?: T; history: T[] }) => T | Promise<T>;
  until?: (result: T, iteration: { index: number; history: T[] }) => boolean | Promise<boolean>;
}
```

`FlowRuntimeImpl.loop(...)` already provides important durable behavior:

- clamps `maxIterations` to a bounded range;
- starts one `loop.iteration` node per iteration through `startNodeRun(...)`;
- consumes `loopIterations` budget;
- appends `pam.loop.iteration_started` and `pam.loop.iteration_completed` events;
- records per-iteration output in the durable event log;
- persists a flow graph snapshot through `persistGraph("loop", ...)`;
- emits a terminal ProgramRun event through `finishProgramRun(...)`.

This means `pamLoop` should not reimplement loop event plumbing. It should structure typed state/work-item/reducer semantics around the existing flow loop body and `until` hooks.

### Current gap in `flow.loop(...)`

The current primitive is generic over the history item type `T`, but it does **not** provide first-class concepts for:

- typed loop input;
- typed mutable/reduced state;
- typed work-item selection/frontier;
- typed program input mapping;
- typed program output validation;
- an explicit reducer contract;
- per-iteration observations/checkpoints tied to the loop iteration node;
- a preferred profile model for Ralph-like autonomous implementation.

Current state can be modeled manually in a closure around `flow.loop(...)`, but the contract is implicit and not standardized.

### `runRalphLikeLoop(...)` has useful behavior but is too specific

`packages/pam/src/std/autonomousLoop.ts` defines:

- `RalphLikeTaskSpec`
- `RunRalphLikeLoopOptions<TState>`
- `RalphLikeIterationInput<TState>`
- `RalphLikeIterationResult<TState>`
- `RalphLikeLoopRunResult<TState>`
- `createRalphLikeLoopController(...)`
- `runRalphLikeLoop(...)`

Useful behaviors to preserve or generalize:

- explicit state update: `state = result.state`;
- per-iteration observations through `DurableObservationService`;
- per-iteration checkpoints through `DurableRuntimeControlService.checkpoint(...)`;
- pause/cancel boundary checks through `DurableRuntimeControlService.readState(...)`;
- budget consumption;
- reflection cadence support;
- durable `ProgramRun`/`NodeRun` projections.

Limitations:

- the vocabulary is Ralph-specific (`RalphLikeTaskSpec`, `std.ralph.iteration`, `std.ralph.reflection`);
- work items are implicit iterations, not typed selectable items/frontiers;
- the step callback is not a typed agent/program/flow adapter;
- reflection is built into the core loop instead of being modeled as a loop profile or ordinary work item;
- it manually appends durable events instead of building on `flow.loop(...)`.

### `std.ralph.loop` exists but is currently a skeleton/demo

`packages/pam/src/programs/standardPrograms.ts` registers built-in program id `std.ralph.loop`.

Its `standardRunner` delegates to `runRalphLikeLoop(...)`, but the step implementation only updates `lastIteration` and completes at `maxIterations`:

```ts
step({ state, iteration }) {
  return {
    state: { ...(record(state)), lastIteration: iteration },
    summary: `Standard Ralph loop iteration ${iteration}`,
    completed: iteration + 1 >= Number(input.maxIterations ?? 1)
  };
}
```

This is useful as a durable standard-behavior skeleton, but it is not the requested generic typed work-item/program/reducer loop.

### RLM workspace demonstrates typed frontier processing, but is a separate standard behavior

`packages/pam/src/std/rlmWorkspace.ts` defines a frontier-oriented behavior:

- `RlmWorkItem<TPayload>`
- `RunRlmWorkspaceOptions<TPayload>`
- `runRlmWorkspace(...)`
- `projectRlmWorkspace(...)`

It demonstrates useful patterns for typed work items, frontier observations, context handles, fanout/depth/call budget accounting, and specialized projection sections. However, it is manually implemented as a separate standard behavior and should not become the generic loop substrate. `pamLoop` can borrow its work-item/frontier vocabulary while remaining built on `flow.loop(...)`.

## Existing program execution model

PAM programs are first-class durable orchestration artifacts. `packages/pam/docs/programs.md` states that programs produce `ProgramRun` and `NodeRun` projections; PAM does not introduce a separate workflow object.

Relevant files and symbols:

- `packages/pam/src/programs/types.ts`
  - `TrustedProgramDefinition<TInput, TOutput>`
  - `TrustedProgramRunContext<TInput>`
  - `RunProgramRequest`
  - `RunProgramResult`
  - `LoadedProgramDefinition`
- `packages/pam/src/programs/runner.ts`
  - `runLoadedProgram(...)`
  - `runProgram(...)`
  - input/output validation through existing `TypedSchema`/JSON Schema support
- `packages/pam/src/programs/standardPrograms.ts`
  - `standardProgramDefinitions()`
- `packages/pam/src/programs/loader.ts`
  - `builtinProgramDefinitions()` delegates to `standardProgramDefinitions()`

Current program runner behavior matters for `pamLoop`:

- standard behaviors own their durable events inside `standardRunner`;
- Flow IR programs execute through `executeFlowProgramIR(...)`;
- trusted TypeScript programs are wrapped by `runLoadedProgram(...)`, which appends `pam.program_run.started` before calling `trustedModule.run(...)` and appends `pam.program_run.completed` afterward;
- current `TrustedProgramRunContext` does **not** expose a typed `FlowRuntime`.

This creates an integration gap: a trusted program that wants to use `flow.loop(...)` in the same `ProgramRun` needs a program-bound `FlowRuntime` that does not duplicate `ProgramRun` start/terminal events.

## Existing durable projection model

`packages/pam/src/kernel/runtime/types.ts` defines projection shapes:

- `ProgramRunProjection`
- `NodeRunProjection`
- `CheckpointProjection`
- `ObservationEnvelopeProjection`
- `BudgetLedgerProjection`
- `ContextHandleProjection`
- `AgentSessionBindingProjection`
- `DurableExecutionIndex`

`packages/pam/src/services/projections.ts` reconstructs UI/object views from durable events. It already has specialized sections for Ralph-like loops and RLM workspaces:

- `loopProjectionSections(...)`
- `rlmProjectionSections(...)`
- `specializedProgramRunSections(...)`

Current loop projection specialization only detects `std.ralph` program/node types. A generic `pamLoop` should add projection sections keyed by stable `pamLoop` metadata or node types rather than reusing Ralph names.

## Existing observation and checkpoint primitives

`packages/pam/src/kernel/runtime/observation.ts` provides `DurableObservationService.record(...)` and `ObservationEnvelopeInput`.

`packages/pam/src/kernel/runtime/control.ts` provides:

- `DurableRuntimeControlService.checkpoint(...)`
- `pauseProgramRun(...)`
- `resumeProgramRunFromCheckpoint(...)`
- `cancelProgramRun(...)`
- `assertRunnable(...)`
- `readState(...)`

`flow.loop(...)` currently hides each iteration `nodeRunId` from the loop body, and `FlowRuntime.checkpoint(...)` does not accept a node id. This makes it difficult for a helper built strictly over `flow.loop(...)` to record per-iteration observations/checkpoints with the same fidelity as `runRalphLikeLoop(...)`.

## External dependencies and documentation

No new external runtime dependencies are required.

Existing dependencies and docs to rely on:

- `zod` via `packages/pam/src/sdk/schema.ts` for existing `TypedSchema` normalization and JSON Schema conversion.
- Existing Bun/TypeScript workspace tooling.
- Existing PAM docs:
  - `packages/pam/README.md`
  - `packages/pam/docs/durable-behaviors.md`
  - `packages/pam/docs/programs.md`
- Existing examples:
  - `packages/pam/examples/flows/flow-algebra.ts`
  - `packages/pam/examples/flows/durable-behaviors.ts`
  - `packages/pam/examples/programs/review-loop.ts`

The standalone Ralph extension is reference-only. The new design should not depend on `npm:@tmustier/pi-ralph-wiggum`.

## Constraints

Confirmed constraints for this design:

- Do not implement code in this session.
- Keep all RFC/design artifacts inside `docs/plans/pam-loop/`.
- Prefer existing PAM `flow`, `programs`, `std`, `services`, `kernel`, and `sdk` layers.
- Do not introduce a separate workflow object; use existing `ProgramRun`/`NodeRun` projections.
- Do not make Ralph-specific behavior the core abstraction.
- Do not claim full resumable JavaScript continuation. Current durable resume is event/control-state oriented unless a future implementation reconstructs work from checkpoints.
