# 03 — File-level change plan

This document is an implementation inventory. It describes expected code/doc/test edits for a future implementation agent. It does not implement the design.

## New files

### `packages/pam/src/std/pamLoop.ts`

Purpose: define the generic `pamLoop(...)` helper, types, normalizers, schema validation helpers, and small runner adapters.

Expected exports:

- `pamLoop(...)`
- `PamLoopOptions<...>`
- `PamLoopResult<...>`
- `PamLoopStatus`
- `PamLoopNext<TWorkItem>`
- `PamLoopProgramResult<TProgramOutput>`
- `PamLoopReduction<TState>`
- `PamLoopIterationRecord<...>`
- `pamLoopAgentRunner(...)`
- `pamLoopFlowRunner(...)`
- optional second-phase `pamLoopProgramRunner(...)`

Responsibilities:

- validate schemas through existing `TypedSchema` contracts;
- run the generic loop by calling `options.flow.loop(...)` exactly once;
- maintain current state in a closure around `flow.loop(...)`;
- call `next`, `map`, `run`, `reduce`, `until`, and `finalize` in the documented order;
- normalize failures into `PamLoopStatus`/`PamLoopProgramResult`;
- optionally record observations and checkpoints using new flow helpers;
- avoid direct `PamExecutionLog` appends except through existing flow/kernel helpers.

### `packages/pam/test/pam-loop.test.ts`

Purpose: deterministic unit/integration coverage for the new generic loop helper.

Initial tests:

1. typed input/state/work item/program input/program output/final output validation;
2. reducer updates state and terminates with `done`;
3. max iteration exhaustion preserves frontier state;
4. `pamLoopAgentRunner` normalizes `flow.call` results;
5. schema failure returns/records `output_invalid`;
6. observation/checkpoint metadata is tied to the loop iteration node;
7. `ProgramRun`/`NodeRun` projection includes generic loop sections.

### Optional later: `packages/pam/examples/programs/pam-loop-review.ts`

Purpose: trusted TypeScript program example showing `defineProgram(...)` + `pamLoop(...)` + `ctx.flow`.

## Existing files to update

### `packages/pam/src/flow.ts`

Current symbols:

- `LoopOptions<T>`
- `LoopResult<T>`
- `FlowRuntime`
- `CreateFlowOptions`
- `FlowRuntimeImpl.loop(...)`
- `FlowRuntimeImpl.checkpoint(...)`
- `FlowRuntimeImpl.ensureProgramRunStarted(...)`
- `FlowRuntimeImpl.finishProgramRun(...)`

Expected changes:

1. Add `LoopIterationContext<T>` with `index`, `nodeId`, `nodeRunId`, `previous`, and `history`.
2. Update `LoopOptions<T>.body` and `until` to use the named context type.
3. Add/extend a loop status union to include `paused`, `output_invalid`, and `timeout` where appropriate.
4. Pass `nodeRunId`/`nodeId` into the loop body.
5. Stop `flow.loop(...)` on any terminal/non-success iteration status returned by the body.
6. Catch `DurableRuntimeControlError` from pause/cancel boundaries and return a typed loop status rather than throwing when possible.
7. Add `FlowCheckpointOptions` and extend `checkpoint(...)` to pass `nodeRunId`, `checkpointId`, and `stateRef` to `DurableRuntimeControlService.checkpoint(...)`.
8. Add `observe(...)` to `FlowRuntime`, implemented via `DurableObservationService`.
9. Add `programId`, `programInput`, `parentProgramRunId`, and `terminalMode` to `CreateFlowOptions`.
10. Replace hard-coded ProgramRun `programId: "flow"` with `options.programId ?? "flow"`.
11. Include `options.programInput` and `options.parentProgramRunId` in the ProgramRun started event.
12. Make `finishProgramRun(...)` no-op when `terminalMode === "external"`.

Implementation cautions:

- Preserve existing `flow.loop(...)` call sites; added context fields must be backward-compatible.
- Preserve terminal invariant documented in `packages/pam/docs/durable-behaviors.md`.
- Avoid changing `FlowCallBuilder`/`FlowSpawnBuilder` semantics.

### `packages/pam/src/std/index.ts`

Current role: barrel export for standard durable behaviors.

Expected changes:

- export `pamLoop(...)` and all public `PamLoop*` types;
- keep existing Ralph/RLM exports for compatibility.

### `packages/pam/src/sdk/index.ts`

Current exports include `createFlow`, `flow`, `runRalphLikeLoop`, `runRlmWorkspace`, `defineProgram`, and flow/std types.

Expected changes:

- export `pamLoop(...)` and `PamLoop*` types;
- export any new `FlowLoopStatus`, `LoopIterationContext`, `FlowCheckpointOptions`, and flow observation types;
- keep `runRalphLikeLoop` exported but document it as compatibility/deprecated once migrated.

### `packages/pam/src/programs/types.ts`

Current symbols:

- `TrustedProgramRunContext<TInput>`
- `RunProgramResult`
- `RunProgramRequest`

Expected changes:

1. Add `flow: FlowRuntime` to `TrustedProgramRunContext<TInput>`.
2. Consider adding `paused` to `RunProgramResult["status"]` if program execution can now return a paused durable status.
3. Consider adding child-run lineage fields to `RunProgramRequest` for later `pamLoopProgramRunner(...)`:
   - `parentProgramRunId?: string`
   - `parentNodeRunId?: string`

### `packages/pam/src/programs/runner.ts`

Current symbols:

- `runLoadedProgram(...)`
- `resultStatus(...)`
- trusted TypeScript ProgramRun wrapping logic

Expected changes:

1. Create a program-bound `FlowRuntime` for `TrustedProgramRunContext.flow`.
2. For trusted TypeScript programs, use `terminalMode: "external"` so `ctx.flow` can record child nodes without duplicating runner-owned ProgramRun terminal events.
3. For standard programs, pass a flow in context with `terminalMode: "auto"` so standard behavior migration can use `pamLoop` directly.
4. Update `resultStatus(...)` if `paused` is added as a first-class `RunProgramResult` status.
5. Preserve trusted TypeScript confirmation behavior.
6. Preserve input/output validation behavior.

### `packages/pam/src/programs/standardPrograms.ts`

Current standard programs:

- `std.ralph.loop`
- `std.rlm.workspace`

Expected changes:

1. After `pamLoop` core is tested, update `std.ralph.loop` to use the Ralph profile over `pamLoop`.
2. Keep the public input schema compatible for `std.ralph.loop`.
3. Keep the program id `std.ralph.loop` for migration compatibility.
4. Optionally add a new constrained profile program later, such as `std.pam.agent-loop`, only if it has a JSON-configurable reducer/profile and does not require arbitrary code.

### `packages/pam/src/std/autonomousLoop.ts`

Current symbols:

- `runRalphLikeLoop(...)`
- `RunRalphLikeLoopOptions<TState>`
- `RalphLikeLoopRunResult<TState>`
- `createRalphLikeLoopController(...)`

Expected changes:

Migration should be staged:

1. First, leave this file unchanged while `pamLoop` lands.
2. Add behavior-parity tests comparing the Ralph profile output/events to current `runRalphLikeLoop(...)`.
3. Replace the implementation of `runRalphLikeLoop(...)` with a compatibility wrapper over the Ralph profile when parity is acceptable.
4. Retain exported types until a later breaking-change window.
5. Add deprecation JSDoc only after compatibility wrapper is available.

### `packages/pam/src/services/projections.ts`

Current relevant symbols:

- `loopProjectionSections(...)` for `std.ralph.*`
- `rlmProjectionSections(...)`
- `specializedProgramRunSections(...)`

Expected changes:

1. Add `pamLoopProjectionSections(...)`.
2. Detect generic loop records by stable metadata such as:
   - `node.output.loopKind === "pamLoop"`;
   - `run.programId === "std.pam.loop"` if such a profile program is introduced;
   - `node.nodeType === "loop.iteration"` with `loopKind` output metadata.
3. Add sections for status, work items, checkpoints, observations, budgets, artifact refs, and child refs.
4. Keep Ralph projection sections for compatibility during migration.

### `packages/pam/src/selftest.ts`

Current selftest verifies built-in programs include `std.ralph.loop` and `std.rlm.workspace`, and runs `std.ralph.loop`.

Expected changes:

- After `std.ralph.loop` migrates, ensure the selftest still passes.
- If adding a new constrained standard `pamLoop` profile program, add a light registry/selftest check for it.

### `packages/pam/README.md`

Expected changes after implementation:

- Update flow/durable behavior examples to prefer `pamLoop(...)` for iterative orchestration.
- Keep `flow.loop(...)` documented as the low-level primitive.
- Mark Ralph-like helpers as compatibility/profile APIs.

### `packages/pam/docs/durable-behaviors.md`

Expected changes after implementation:

- Add a `pamLoop` section explaining durable events, checkpoints, observations, and profiles.
- Move Ralph-like loop docs under “profiles/compatibility”.
- Explicitly state that full live continuation from checkpoint is still deferred unless implemented.

### `packages/pam/docs/programs.md`

Expected changes after implementation:

- Document using `pamLoop(...)` inside trusted TypeScript programs via `ctx.flow`.
- Show a minimal `defineProgram(...)` example.
- Clarify trusted-local callback boundary.

### `packages/pam/examples/flows/durable-behaviors.ts`

Expected changes:

- Add a `pamLoopExample()` using an in-memory or mesh log-backed flow.
- Keep existing Ralph/RLM examples until migration is complete.

### `packages/pam/examples/flows/flow-algebra.ts`

Expected changes:

- Optionally add a `pamLoop` example that runs a `flow.chain()` per work item.

### `packages/pam/examples/programs/review-loop.ts`

Expected changes:

- Optionally replace the current static example with a real `pamLoop(...)` example after `TrustedProgramRunContext.flow` exists.

## Existing tests to update

### `packages/pam/test/flow.test.ts`

Add/adjust tests for:

- `LoopIterationContext` includes `nodeRunId` and `nodeId`;
- loop stops on `output_invalid`/`timeout` if status propagation is extended;
- pause/cancel status mapping if implemented;
- richer checkpoints/observations do not break existing loop behavior.

### `packages/pam/test/std-loop.test.ts`

During migration:

- keep current tests passing for `runRalphLikeLoop(...)`;
- add parity tests for the Ralph profile over `pamLoop`;
- update exported-surface assertions to include `pamLoop`.

### `packages/pam/test/program-run.test.ts`

Add tests for:

- trusted TypeScript program receives `ctx.flow`;
- `pamLoop({ flow: ctx.flow, ... })` produces `NodeRun`s under the same `ProgramRun`;
- runner does not emit duplicate terminal events.

### `packages/pam/test/loop-rlm-projections.test.ts`

Add tests for generic `pamLoop` projection sections and keep Ralph/RLM specialized tests passing.

### `packages/pam/test/program-registry.test.ts`

If a new constrained standard profile program is added, update registry expectations.

## Files intentionally out of scope

- `packages/hunkdiff/**` — unrelated live Hunk review integration.
- `packages/prompt-workbench/**` — prompt preparation only.
- `packages/improvement-kit/**` — generic feedback/proposals, not PAM orchestration.
- `packages/shared/**` — no new shared primitive is needed for the MVP.
- `packages/dummy-model/**` — only relevant if future Pi CLI/E2E tests need deterministic model behavior.
