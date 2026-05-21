# Evidence

This file records exact supporting evidence used by the RFC. Paths are relative to repository root unless absolute.

## Repository/package boundaries

### `AGENTS.md`

Evidence:

- PAM owns durable orchestration: “PAM owns durable orchestration — Agents, flows, policies, runs, manifests, durable logs.”
- Improvement Kit stays generic; Hunkdiff and Prompt Workbench are unrelated to loop orchestration.
- Standard commands: `bun run typecheck`, `bun run test`.

Design impact:

- `pamLoop` belongs in PAM, not shared/improvement-kit/prompt-workbench/hunkdiff.

### `packages/pam/AGENTS.md`

Evidence:

- PAM package role: “Pi-native durable typed/composite agent runtime and orchestration SDK.”
- Main concepts include typed agents, flows, policies, `ProgramRun`/`NodeRun`, manifests, durable events, structured output.
- Common pitfalls include durable event compatibility and treating cancellation as side-effect rollback.

Design impact:

- The new abstraction should use existing durable ProgramRun/NodeRun/event model.

## Flow loop primitive

### `packages/pam/src/flow.ts` — `LoopOptions<T>`

Current symbol:

```ts
export interface LoopOptions<T> {
  maxIterations: number;
  body: (iteration: { index: number; previous?: T; history: T[] }) => T | Promise<T>;
  until?: (result: T, iteration: { index: number; history: T[] }) => boolean | Promise<boolean>;
}
```

Claim supported:

- `flow.loop(...)` is generic but lacks first-class typed state/work-item/reducer concepts.

### `packages/pam/src/flow.ts` — `LoopResult<T>`

Current symbol:

```ts
export interface LoopResult<T = unknown> {
  status: "succeeded" | "exhausted" | "failed" | "blocked" | "cancelled";
  iterations: number;
  history: T[];
  last?: T;
  flowGraphRef?: string;
}
```

Claim supported:

- Current loop status does not include `paused`, `output_invalid`, or `timeout`.

### `packages/pam/src/flow.ts` — `FlowRuntimeImpl.loop(...)`

Evidence summary:

- Creates `nodeId = loop:${index}` and `nodeRunId = node-${randomUUID()}` per iteration.
- Calls `startNodeRun(nodeRunId, "loop.iteration", { nodeId, index })`.
- Appends `pam.loop.iteration_started` and `pam.loop.iteration_completed`.
- Calls `withProgramTerminalSuppressed(...)` around `options.body(...)`.
- Pushes each body result into `history`.
- Stops on result status `failed`, `blocked`, or `cancelled`.
- Persists graph through `persistGraph("loop", ...)`.
- Calls `finishProgramRun(status, { flowGraphRef, iterations })`.

Claims supported:

- `flow.loop(...)` is the right durable substrate.
- Nested flow calls/chains can run inside the loop body without prematurely completing the ProgramRun because terminal emission is suppressed inside the body.
- `nodeRunId` exists internally but is not exposed to the body today.

### `packages/pam/src/flow.ts` — `FlowRuntimeImpl.ensureProgramRunStarted(...)`

Evidence summary:

- Appends `pam.program_run.started` with `programId: "flow"`.
- Does not currently expose program id/input binding for standard/trusted program contexts.

Design impact:

- Program-bound flows need `programId`/`programInput` options.

### `packages/pam/src/flow.ts` — `FlowRuntimeImpl.checkpoint(...)`

Current behavior summary:

- Calls `DurableRuntimeControlService.checkpoint(this.flowId, { label, metadata })`.
- Does not accept `nodeRunId`, `checkpointId`, or `stateRef` through the public flow method.

Design impact:

- `pamLoop` needs richer checkpoint options to match Ralph-style per-iteration checkpoints.

## Ralph-like loop standard behavior

### `packages/pam/src/std/autonomousLoop.ts` — `RunRalphLikeLoopOptions<TState>`

Current symbol includes:

- `task: RalphLikeTaskSpec`
- `initialState: TState`
- `maxIterations`
- `reflectEvery`
- `budget`
- `step(input: RalphLikeIterationInput<TState>)`
- `shouldComplete(...)`
- `reflect(...)`

Claim supported:

- Ralph loop has explicit state update hooks and reflection, but is task/Ralph-specific.

### `packages/pam/src/std/autonomousLoop.ts` — `runRalphLikeLoop(...)`

Evidence summary:

- Creates `programRunId` default `ralph-loop-${randomUUID()}`.
- Uses `programId` default `std.ralph.loop`.
- Appends `pam.program_run.started` manually.
- For each iteration, appends `pam.loop.iteration_started` and `pam.flow.node_started` with `nodeType: "std.ralph.iteration"`.
- Calls `options.step(...)`.
- Updates state through `state = result.state`.
- Records observations with `DurableObservationService.record(...)`.
- Records checkpoints with deterministic ids like `${programRunId}:iteration:${iteration}:checkpoint`.
- Optionally records reflection nodes with `nodeType: "std.ralph.reflection"`.
- Returns `succeeded`, `exhausted`, `failed`, `paused`, or `cancelled`.

Claims supported:

- This behavior contains valuable reducer/checkpoint/observation patterns.
- It is too Ralph-specific and manually implemented to be the new core primitive.

## Standard program registry

### `packages/pam/src/programs/standardPrograms.ts` — `std.ralph.loop`

Evidence summary:

- Built-in program id: `std.ralph.loop`.
- Input schema fields: `task`, `maxIterations`, `reflectEvery`, `initialState`, `checklist`.
- `standardRunner` delegates to `runRalphLikeLoop(...)`.
- The built-in step only sets `lastIteration` and marks completed at `maxIterations`.

Claims supported:

- Built-in Ralph program exists.
- Current built-in behavior is a durable skeleton/demo, not a generic work-item/program/reducer loop.

### `packages/pam/src/programs/runner.ts` — `runLoadedProgram(...)`

Evidence summary:

- Validates program input with `validateInput(...)`.
- Generates `programRunId` with `programRunIdFor(program.id)`.
- For standard behaviors, calls `program.standardRunner(runCtx)` and derives status from output.
- For Flow IR, calls `executeFlowProgramIR(...)`.
- For trusted TypeScript, appends `pam.program_run.started`, calls `trustedModule.run(...)`, validates output, then appends `pam.program_run.completed`.

Claims supported:

- Programs are first-class durable orchestration artifacts.
- Trusted TypeScript program integration needs care to avoid duplicate ProgramRun terminal events when adding `ctx.flow`.

### `packages/pam/src/programs/types.ts`

Relevant symbols:

- `TrustedProgramDefinition<TInput, TOutput>`
- `TrustedProgramRunContext<TInput>`
- `RunProgramRequest`
- `RunProgramResult`
- `LoadedProgramDefinition`

Evidence:

- `TrustedProgramRunContext` currently includes `serviceContext`, `programRunId`, `input`, policy/model/mode/timeout/context/artifacts.
- It does not currently expose `flow`.

Design impact:

- Add `ctx.flow` for program-bound loops.

## SDK exports and schema support

### `packages/pam/src/sdk/index.ts`

Evidence summary:

- Exports `createFlow`, `flow`.
- Exports `runRalphLikeLoop`, `runRlmWorkspace`, recursive helpers.
- Exports flow types including `LoopOptions` and `LoopResult`.
- Exports `defineProgram` and program types.
- Exports schema utilities and `TypedSchema`.

Design impact:

- `pamLoop` should be exported here as the preferred public SDK helper.

### `packages/pam/src/sdk/schema.ts`

Relevant symbols:

- `TypedSchema<T>`
- `normalizeSchema(...)`
- `toJsonSchema(...)`
- `isTypedSchema(...)`
- `z`

Evidence summary:

- Existing PAM schemas use Zod-compatible `parse`/`safeParse` and JSON Schema conversion.

Design impact:

- `pamLoop` should reuse `TypedSchema`, not introduce a new schema system.

## Durable projections and observations

### `packages/pam/src/kernel/runtime/types.ts`

Relevant symbols:

- `ProgramRunProjection`
- `NodeRunProjection`
- `CheckpointProjection`
- `ObservationEnvelopeProjection`
- `BudgetLedgerProjection`
- `DurableExecutionIndex`

Claim supported:

- Durable loop observability should be represented with existing projection objects.

### `packages/pam/src/kernel/runtime/observation.ts` — `DurableObservationService`

Evidence summary:

- `ObservationEnvelopeInput` supports summary, refs, artifact/context/raw-output refs, child invocation ids, omitted bytes, confidence, and metadata.
- Raw output is intentionally unsupported in durable observation payloads; use artifact/context refs.

Design impact:

- `pamLoop` observations should summarize and reference outputs, not embed raw large outputs.

### `packages/pam/src/kernel/runtime/control.ts` — `DurableRuntimeControlService`

Evidence summary:

- Supports checkpoints, pause/resume/cancel, subtree cancellation, `readState(...)`, and `assertRunnable(...)`.
- Checkpoint API supports `nodeRunId`, `checkpointId`, `stateRef`, and metadata.

Design impact:

- Flow-level checkpoint helper should expose the existing richer checkpoint options.

### `packages/pam/src/services/projections.ts`

Relevant symbols:

- `loopProjectionSections(...)`
- `rlmProjectionSections(...)`
- `specializedProgramRunSections(...)`
- `projectProgramRunObject(...)`

Evidence summary:

- `loopProjectionSections(...)` currently detects Ralph-specific node types (`std.ralph.iteration`, `std.ralph.reflection`) and program ids starting with `std.ralph`.
- `rlmProjectionSections(...)` handles RLM workspace-specific metadata.

Design impact:

- Add generic `pamLoop` projection sections instead of overloading Ralph projection names.

## RLM workspace reference

### `packages/pam/src/std/rlmWorkspace.ts`

Relevant symbols:

- `RlmWorkItem<TPayload>`
- `RunRlmWorkspaceOptions<TPayload>`
- `RlmStepResult<TPayload>`
- `runRlmWorkspace(...)`
- `projectRlmWorkspace(...)`

Evidence summary:

- Demonstrates typed frontier, child items, observations, context handles, and budget accounting.

Design impact:

- `pamLoop` should support frontier/work-item loops but not prescribe RLM's exact state shape.

## Documentation evidence

### `packages/pam/docs/durable-behaviors.md`

Evidence summary:

- PAM has kernel primitives, standard behaviors, and userspace programs.
- Custom iterative orchestration should use durable programs/SDK standard behaviors.
- Current standard behavior exports include `runRalphLikeLoop`, recursive Ralph helpers, and `runRlmWorkspace`.
- Full continuation entrypoints from checkpoints are explicitly deferred.

Design impact:

- `pamLoop` should be documented as a standard SDK behavior over existing durable primitives.
- The design must not promise full live continuation/resume.

### `packages/pam/docs/programs.md`

Evidence summary:

- PAM programs are first-class durable orchestration artifacts.
- Programs produce `ProgramRun` and `NodeRun` projections; no separate workflow object.
- Program discovery includes built-ins, project-local `.pi/pam/programs/*`, and global programs.
- Trusted TypeScript requires explicit confirmation.

Design impact:

- `pamLoop` reusable workflows should be trusted TypeScript programs, not a new workflow object.

### `packages/pam/README.md`

Evidence summary:

- PAM already advertises flow algebra including `loop`.
- Composite agent examples use `ctx.flow.loop(...)` for implement/review loops.
- Durable standard behavior examples currently show `runRalphLikeLoop(...)` and `runRlmWorkspace(...)`.

Design impact:

- Docs should be updated to recommend `pamLoop(...)` for generic iterative orchestration while preserving low-level `flow.loop(...)` examples.

## Test evidence

### `packages/pam/test/flow.test.ts`

Evidence summary:

- Tests `flow.loop(...)` success, exhaustion, and budget consumption.

Design impact:

- New flow substrate changes need targeted updates here.

### `packages/pam/test/std-loop.test.ts`

Evidence summary:

- Tests `runRalphLikeLoop(...)` durable events, checkpoints, observations, reflection, pause/cancel, and SDK exports.

Design impact:

- Ralph profile migration needs parity tests here.

### `packages/pam/test/loop-rlm-projections.test.ts`

Evidence summary:

- Tests specialized ProgramRun projection sections for Ralph-like loops and RLM workspace.

Design impact:

- Generic `pamLoop` projection sections should be tested alongside existing specialized sections.

### `packages/pam/test/program-run.test.ts`

Evidence summary:

- Tests Flow IR program execution and trusted TypeScript program confirmation/execution into durable ProgramRun projections.

Design impact:

- Add trusted `ctx.flow`/`pamLoop` program integration tests here.
