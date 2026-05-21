# 04 — Atomic implementation plan

Each step below should be independently reviewable and should keep existing tests green unless explicitly marked as a migration step. Prefer small pull requests/changesets.

## Phase 0 — Baseline confirmation

### Step 0.1 — Verify current behavior

- Run targeted tests before changing runtime code:
  - `cd packages/pam && bun test test/flow.test.ts test/std-loop.test.ts test/loop-rlm-projections.test.ts test/program-run.test.ts`
- Record current failures, if any, before touching implementation.

Acceptance:

- Baseline results are known.
- No code changes yet.

## Phase 1 — Make `flow.loop(...)` a sufficient substrate

### Step 1.1 — Add named loop context and node ids

Files:

- `packages/pam/src/flow.ts`
- `packages/pam/src/sdk/index.ts`

Tasks:

1. Add `LoopIterationContext<T>`.
2. Change `LoopOptions<T>.body` and `until` to use the named context type.
3. Pass `nodeId` and `nodeRunId` into `body`.
4. Preserve existing `index`, `previous`, and `history` fields.
5. Export the new type from the SDK.

Tests:

- Add a focused `flow.test.ts` assertion that `body` receives a non-empty `nodeRunId` and `nodeId`.

Acceptance:

- Existing `flow.loop(...)` call sites still compile.
- `nodeRunId` is available to higher-level helpers.

### Step 1.2 — Extend loop status propagation

Files:

- `packages/pam/src/flow.ts`
- `packages/pam/src/sdk/index.ts`

Tasks:

1. Add a `FlowLoopStatus` union or extend `LoopResult<T>["status"]` additively.
2. Include `paused`, `output_invalid`, and `timeout` if implementation chooses to surface them.
3. Teach `FlowRuntimeImpl.loop(...)` to stop on terminal/non-success statuses from iteration records.
4. Catch `DurableRuntimeControlError` at iteration boundaries and convert to `paused`/`cancelled` where safe.
5. Ensure budget exhaustion remains `blocked`.

Tests:

- `flow.loop(...)` returns `output_invalid` when body returns `{ status: "output_invalid" }`.
- `flow.loop(...)` still returns `blocked` for budget exhaustion.
- Existing success/exhaustion tests still pass.

Acceptance:

- Status propagation is explicit and typed.
- No generic loop helper has been added yet.

### Step 1.3 — Add flow observation/checkpoint helpers

Files:

- `packages/pam/src/flow.ts`
- `packages/pam/src/sdk/index.ts`

Tasks:

1. Add `FlowCheckpointOptions`.
2. Extend `FlowRuntime.checkpoint(...)` to accept optional node/checkpoint/state-ref metadata.
3. Add `FlowRuntime.observe(...)` using `DurableObservationService`.
4. Export related types.

Tests:

- A loop body records a checkpoint with `nodeRunId`; `buildDurableExecutionIndex(...)` links it to that node.
- A loop body records an observation with `nodeRunId`; projection/index includes it.

Acceptance:

- Higher-level loops can preserve Ralph-style checkpoint/observation fidelity without manual event append code.

### Step 1.4 — Add program-bound flow options

Files:

- `packages/pam/src/flow.ts`

Tasks:

1. Add `programId`, `programInput`, `parentProgramRunId`, and `terminalMode` to `CreateFlowOptions`.
2. Persist `programId`, `programInput`, and `parentProgramRunId` in `pam.program_run.started`.
3. Make terminal emission a no-op when `terminalMode === "external"`.
4. Preserve current default behavior when options are omitted.

Tests:

- A flow created with `programId: "example.program"` produces a `ProgramRunProjection.programId` of `example.program`.
- A flow created with `terminalMode: "external"` can record nodes without emitting terminal ProgramRun events.

Acceptance:

- Program runner can safely provide `ctx.flow` in later phases.

## Phase 2 — Add generic `pamLoop(...)`

### Step 2.1 — Add types and validation helpers

Files:

- `packages/pam/src/std/pamLoop.ts`
- `packages/pam/src/std/index.ts`
- `packages/pam/src/sdk/index.ts`

Tasks:

1. Add the public `PamLoop*` type contracts.
2. Add internal schema parsing helper that uses existing `TypedSchema.safeParse/parse`.
3. Add normalization helper for reducer returns (`TState` vs `{ state, ... }`).
4. Export through std and SDK barrels.

Tests:

- Compile/typecheck only at this step, plus a minimal test that exported symbols exist.

Acceptance:

- Public API is available but may not yet run full loops.

### Step 2.2 — Implement the `pamLoop(...)` execution skeleton over `flow.loop(...)`

Files:

- `packages/pam/src/std/pamLoop.ts`
- `packages/pam/test/pam-loop.test.ts`

Tasks:

1. Validate `input`.
2. Compute and validate initial state.
3. Call `options.flow.loop(...)` once.
4. Inside body: call `next`; if done, return a terminal iteration record.
5. If item exists: validate item, call `map`, validate program input, call `run`, validate program output, call reducer, validate new state.
6. Implement `until` and `finalize` handling.
7. Return `PamLoopResult` with final state/output/history.

Tests:

- Reducer updates a counter and terminates after two iterations.
- `maxIterations` exhaustion returns `exhausted` and preserves state.
- `next` returning done before work returns `succeeded` with zero or one terminal record depending on implementation choice; document the chosen behavior in tests.

Acceptance:

- `pamLoop(...)` uses `flow.loop(...)`; no manual loop event appends.

### Step 2.3 — Add observation/checkpoint support

Files:

- `packages/pam/src/std/pamLoop.ts`
- `packages/pam/test/pam-loop.test.ts`

Tasks:

1. Convert reducer summaries/refs into optional observation envelopes when configured.
2. Record checkpoints according to `checkpoint` option.
3. Include `checkpointIds` and `observationIds` in `PamLoopResult`.
4. Respect `snapshot` mode to avoid bloating durable events.

Tests:

- Iteration observation is tied to the loop iteration `NodeRun`.
- Checkpoint metadata includes iteration and state/frontier summary.
- Large/raw outputs are not required in observation bodies; refs are preserved.

Acceptance:

- Generic loop has durable observability comparable to Ralph without Ralph-specific node types.

### Step 2.4 — Add runner adapters

Files:

- `packages/pam/src/std/pamLoop.ts`
- `packages/pam/test/pam-loop.test.ts`

Tasks:

1. Implement `pamLoopAgentRunner(...)` using `flow.call(...)`.
2. Implement `pamLoopFlowRunner(...)` as a thin normalizer around user-provided flow composition.
3. Defer or implement `pamLoopProgramRunner(...)` depending on whether child ProgramRun lineage support is ready.

Tests:

- Agent runner normalizes `FlowCallResult<T>` into `PamLoopProgramResult<T>`.
- Failed/blocked/output-invalid agent statuses reach reducer.
- Flow runner can execute `flow.chain()` per item.

Acceptance:

- The core loop can run typed agents and arbitrary existing flow compositions.

## Phase 3 — Program integration

### Step 3.1 — Add `ctx.flow` to trusted program context

Files:

- `packages/pam/src/programs/types.ts`
- `packages/pam/src/programs/runner.ts`
- `packages/pam/src/sdk/index.ts`
- `packages/pam/test/program-run.test.ts`

Tasks:

1. Add `flow: FlowRuntime` to `TrustedProgramRunContext<TInput>`.
2. In `runLoadedProgram(...)`, create a program-bound flow for trusted programs.
3. Use `terminalMode: "external"` for trusted programs.
4. Ensure runner-owned terminal event still records validated final output.

Tests:

- A trusted program can call `ctx.flow.loop(...)` and produce `NodeRun`s under the same `ProgramRun`.
- No duplicate ProgramRun terminal events are emitted.
- Existing trusted program tests still pass.

Acceptance:

- Trusted programs can host `pamLoop(...)` directly.

### Step 3.2 — Add a documented trusted program example

Files:

- `packages/pam/examples/programs/review-loop.ts` or a new example file
- `packages/pam/docs/programs.md`

Tasks:

1. Add a small example using `defineProgram(...)`, `ctx.flow`, and `pamLoop(...)`.
2. Document trusted-local callback boundary.

Tests:

- If example is imported by tests, run corresponding program tests; otherwise rely on typecheck.

Acceptance:

- Users have a clear program authoring path.

## Phase 4 — Ralph profile and migration

### Step 4.1 — Add Ralph profile over `pamLoop(...)`

Files:

- `packages/pam/src/std/pamLoop.ts` or `packages/pam/src/std/ralphProfile.ts`
- `packages/pam/test/std-loop.test.ts`

Tasks:

1. Implement a profile that accepts `RunRalphLikeLoopOptions<TState>`-equivalent inputs.
2. Map Ralph task/checklist/state/completion into `pamLoop` input/state/reducer.
3. Model reflection as a profile concern, not core `pamLoop` behavior.
4. Preserve output fields: `programRunId`, `status`, `iterations`, `state`, `checkpointIds`, `observationIds`, `error`.

Tests:

- Existing `std-loop.test.ts` behavior passes against the profile in an opt-in test path.
- Checkpoint and observation ids remain predictable or test expectations are migrated deliberately.

Acceptance:

- Ralph behavior can be represented by `pamLoop`.

### Step 4.2 — Migrate `std.ralph.loop`

Files:

- `packages/pam/src/programs/standardPrograms.ts`
- `packages/pam/src/selftest.ts`
- `packages/pam/test/program-registry.test.ts`
- `packages/pam/test/loop-rlm-projections.test.ts`

Tasks:

1. Replace `std.ralph.loop` implementation with Ralph profile over `pamLoop`.
2. Keep id/input schema/output shape compatible.
3. Update projections if generic loop metadata changes section contents.

Tests:

- Program registry still lists `std.ralph.loop`.
- Selftest still runs `std.ralph.loop`.
- Projection tests still surface loop sections.

Acceptance:

- Built-in Ralph program no longer depends on separate core Ralph loop implementation.

### Step 4.3 — Deprecate or wrap `runRalphLikeLoop(...)`

Files:

- `packages/pam/src/std/autonomousLoop.ts`
- `packages/pam/src/sdk/index.ts`
- `packages/pam/docs/durable-behaviors.md`

Tasks:

1. Replace internals with compatibility wrapper once parity is confirmed.
2. Add JSDoc deprecation pointing to `pamLoop(...)` and Ralph profile.
3. Keep exported types until a future breaking-change window.

Tests:

- Existing callers/tests continue to pass.

Acceptance:

- `pamLoop` is preferred; Ralph helper is compatibility.

## Phase 5 — Projection and docs polish

### Step 5.1 — Add generic projection sections

Files:

- `packages/pam/src/services/projections.ts`
- `packages/pam/test/loop-rlm-projections.test.ts`

Tasks:

1. Add `pamLoopProjectionSections(...)`.
2. Detect `loopKind: "pamLoop"` records.
3. Add status/work-item/checkpoint/observation/budget/artifact sections.

Tests:

- Inspecting a `pamLoop` ProgramRun shows generic loop sections.
- Existing Ralph and RLM sections still render.

Acceptance:

- Operators can inspect generic loops without Ralph-specific labels.

### Step 5.2 — Update docs and examples

Files:

- `packages/pam/README.md`
- `packages/pam/docs/durable-behaviors.md`
- `packages/pam/docs/programs.md`
- relevant examples

Tasks:

1. Document `pamLoop(...)` as preferred for iterative orchestration.
2. Move Ralph to profile/compatibility language.
3. Add examples for agent runner and reducer.
4. State limitations around resume/continuation.

Tests:

- `bun run typecheck:pam` if docs include imported examples.

Acceptance:

- User-facing docs match implementation.

## Final validation gate

After all phases in a branch:

1. `bun run typecheck:pam`
2. `bun run typecheck:test:pam`
3. `bun run test:pam`
4. If cross-package exports changed: `bun run typecheck:src`
5. Before handoff: `jj status 2>/dev/null || git status --short`

Do not run real-model canaries unless a later change explicitly requires provider behavior.
