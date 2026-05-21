# 01 — Context and existing system

## Repository and package constraints

Confirmed from `AGENTS.md` and `packages/pam/AGENTS.md`:

- The repository is a Bun/TypeScript monorepo for Pi extensions and support packages.
- PAM owns durable orchestration: agents, flows, policies, runs, manifests, durable logs, ProgramRuns, NodeRuns, and standard runtime behaviors.
- PAM core should stay role-neutral and avoid special-cased semantic workflows where a generic primitive is possible.
- Trusted TypeScript definitions execute local code; generated/model-authored behavior should use validated boundaries such as Flow IR or approved TypeScript workflows.
- Durable compatibility matters: avoid breaking event/projection compatibility, policy enforcement, cancellation semantics, and ProgramRun terminal invariants.

## Current public architecture

`packages/pam/README.md` describes PAM as a Pi-native, typed, durable, role-neutral TypeScript agent runtime and composition SDK. It exposes:

- typed model-backed and composite agents;
- durable runs, tasks, invocations, flow graphs, events, ProgramRuns, NodeRuns, checkpoints, budgets, context handles, observations, and session bindings;
- flow algebra: `call`, `chain`, `parallel`, `loop`, `thread`, and `fork`;
- standard durable behaviors for `pamLoop`, Ralph-like profiles, recursive helpers, and RLM workspaces.

`packages/pam/docs/durable-behaviors.md` explicitly defines three durable-work layers:

1. Kernel primitives under `src/kernel/**`.
2. Standard behaviors under `src/std/**`, exported from `src/sdk/index.ts`.
3. Userspace programs/agents under examples and project-local `.pi/pam/**` definitions.

The same document states that standard behaviors are ordinary durable programs, not privileged runtime modes. This strongly supports implementing RLM as a profile over a generic standard behavior rather than as bespoke kernel-level scheduling.

## FlowRuntime today

Confirmed in `packages/pam/src/flow.ts`:

- `FlowRuntime` exposes:
  - `call(...)`, `spawn(...)`, `await(...)`, `send(...)`;
  - `chain()`, `parallel(...)`, `loop(...)`;
  - `checkpoint(...)`, `observe(...)`;
  - `pause(...)`, `resume(...)`, `cancel(...)`;
  - `thread(...)`, `forkFrom(...)`.
- `LoopOptions<T>` contains `maxIterations`, `body`, optional `until`, and optional `loopKind`.
- `FlowRuntimeImpl.loop(...)` emits:
  - `pam.flow.node_started` / `pam.flow.node_completed` or failed events for `loop.iteration` NodeRuns;
  - `pam.loop.iteration_started` / `pam.loop.iteration_completed` events;
  - `loopIterations` budget consumption through `DurableBudgetService`;
  - final ProgramRun completion/failure through `finishProgramRun(...)` unless terminal mode is external.
- `FlowRuntimeImpl.ensureProgramRunStarted()` rejects later work after a terminal ProgramRun has been emitted. This is the current ProgramRun terminal invariant that worklist implementations must preserve.

Important implication: `flow.loop(...)` can safely drive repeated worklist turns, but it is not itself the frontier primitive. The missing lower-level primitive is an explicit durable worklist/frontier item lifecycle. A future `pamWorklist(...)` should compose that lifecycle primitive with `flow.loop(...)`/`pamLoop(...)` and must not emit terminal ProgramRun events before all item lifecycle events, NodeRuns, and profile side effects are complete.

## Flow IR today

Confirmed in `packages/pam/src/kernel/flow-ir/nodes.ts`:

`FlowNodeKind` currently includes:

```text
call, spawn, await, send,
sequence, parallel, map, reduce,
branch, loop, guard, context,
observe, checkpoint, final
```

There is no `worklist` node today. Validators and policy checks currently cover node count, loop iterations, parallel fanout, allowed/denied node kinds, targets, and fresh-session policy.

Confirmed in `packages/pam/src/kernel/flow-ir/executor.ts`:

- `executeFlowProgramIR(...)` routes durable primitives through runtime services.
- Loop nodes execute a bounded `for` loop and emit loop iteration events.
- Map/reduce are available but are not dynamic-frontier primitives; they operate over resolved items/inputs rather than letting each item result alter the future frontier.

Important implication: Flow IR `worklist` should be deferred until generic worklist semantics are stable. A first-class IR node will need additional validator/policy bounds such as `maxWorklistItems`, `maxWorklistDepth`, and `maxWorklistFanout`.

## Kernel durable projections today

Confirmed in `packages/pam/src/kernel/runtime/types.ts` and `packages/pam/src/kernel/runtime/projectors.ts`:

- `ProgramRunProjection` links node runs, checkpoints, context handles, observations, session bindings, budgets, input/output, status, and parent ProgramRun IDs.
- `NodeRunProjection` links node type, parent node, invocation, manifest, input/output, status, and error.
- `BudgetLedgerProjection`, `ContextHandleProjection`, `ObservationEnvelopeProjection`, and `AgentSessionBindingProjection` are rebuilt from durable events.
- `buildDurableExecutionIndex(...)` constructs projections from event logs and indexes objects by refs such as `programRun:<id>`, `nodeRun:<id>`, `contextHandle:<id>`, and `observation:<id>`.

Important implication: worklist topology should follow the existing event/projection model. The source of truth should be explicit durable worklist lifecycle events, enriched by metadata where useful, not a mutable in-memory or persisted tree table and not observations alone.

## `pamLoop` today

Confirmed in `packages/pam/src/std/pamLoop.ts`:

- `pamLoop(...)` is a typed reducer loop over `FlowRuntime.loop(...)`.
- `PamLoopOptions` models:
  - `input`;
  - `initialState(...)`;
  - `next(...)` returning either an item or done;
  - `map(...)` from work item to program input;
  - `run(...)` producing a `PamLoopProgramResult`;
  - `reduce(...)` producing the next state;
  - optional `until(...)`, `finalize(...)`, checkpointing, observations, snapshots, labels, and schemas.
- `PamLoopIterationRecord` records item IDs, summaries, program inputs, results, reductions, state snapshots, status, done, summary, errors, and metadata.
- Optional schemas validate `input`, `state`, `workItem`, `programInput`, `programOutput`, and final `output`; schema failures map to `output_invalid`.
- It delegates execution to `options.flow.loop(...)` and uses `flow.observe(...)` and `flow.checkpoint(...)` for side effects.

Important implication: `pamWorklist(...)` should reuse `pamLoop(...)` / `flow.loop(...)` as the durable turn engine, but it should not hide the frontier solely inside reducer state. It should also use an explicit durable frontier primitive for item enqueue/start/complete/fail/skip lifecycle transitions.

## Ralph-like loop today

Confirmed in `packages/pam/src/std/ralphProfile.ts` and `packages/pam/src/std/autonomousLoop.ts`:

- `runRalphLikePamLoop(...)` is a Ralph profile over `pamLoop(...)`.
- It maps task/checklist/state into a linear loop work item (`{ kind: "iteration" }`).
- It records Ralph-specific observations/checkpoints/reflections using the generic loop turn’s `nodeRunId`.
- Legacy `runRalphLikeLoop(...)` is now a compatibility wrapper that delegates to `runRalphLikePamLoop(...)`.

Important implication: RLM should follow the same pattern as Ralph: keep public compatibility while moving generic orchestration into a reusable typed combinator.

## Recursive Ralph helpers today

Confirmed in `packages/pam/src/std/recursiveLoop.ts`:

- Recursive Ralph helpers spawn child Ralph-like ProgramRuns and reduce child observations into a parent observation.
- This is ProgramRun subtree composition, not JavaScript call-stack recursion.
- `cancelRecursiveLoopSubtree(...)` delegates to durable runtime control subtree cancellation.

Important implication: the term “recursive” should not become a primitive named `flow.recursive(...)`. PAM’s durable need is dynamic frontier/work generation with safe event/projection boundaries.

## RLM workspace today

Confirmed in `packages/pam/src/std/rlmWorkspace.ts`:

- Public symbols include `runRlmWorkspace(...)`, `projectRlmWorkspace(...)`, `RlmWorkItem`, `RlmStepInput`, `RlmStepResult`, `RunRlmWorkspaceOptions`, `RlmWorkspaceRunResult`, and `RlmWorkspaceProjection`.
- `runRlmWorkspace(...)` currently directly uses kernel services:
  - `DurableBudgetService`;
  - `DurableObservationService`;
  - `DurableRuntimeControlService`;
  - `DurableSessionContextService`.
- It manually emits `pam.program_run.started`, `pam.flow.node_started`, `pam.flow.node_completed` / `pam.flow.node_failed`, and terminal ProgramRun events.
- It processes a FIFO queue of `RlmWorkItem`s, starting with `root`.
- Child item IDs are currently generated as `${parentId}.${index + 1}`.
- Limits include:
  - `maxDepth`;
  - `maxCalls`;
  - `maxFanout`;
  - durable budget counters `rlmCalls`, `rlmDepth`, and `rlmFanout`.
- Each processed item gets:
  - a `std.rlm.step` NodeRun;
  - a context handle of kind `rlm-work-item`;
  - a context peek/read budget event;
  - a fresh child session binding by default via `defaultRlmChildSessionSelection(...)`;
  - frontier/completed/failed/skipped observations with `metadata.rlmWorkspace`.
- `projectRlmWorkspace(...)` reconstructs frontier/completed/failed items from observation metadata rather than reading a stored tree.

Important implication: RLM already is a worklist/frontier loop, but generic lifecycle/scheduling and RLM semantics are fused. The refactor should preserve RLM public behavior while extracting an explicit reusable durable frontier primitive plus a typed scheduler.

## Current projection/UI integration

Confirmed in `packages/pam/src/services/projections.ts`:

- `pamLoopProjectionSections(...)` inspects `pam.loop.iteration_completed` events where `loopKind === "pamLoop"`.
- `rlmProjectionSections(...)` detects RLM workspaces by `programId === "std.rlm.workspace"`, input workspace ID, or `metadata.rlmWorkspace` observations.
- RLM projection sections include workspace summary, frontier, completed, failed, observations, context inspectors, budget summary, and artifact refs.

Confirmed in `packages/pam/src/ui/loopWatchModel.ts`:

- The loop watcher identifies pamLoop ProgramRuns from loop iteration completion events.
- It groups session bindings to loop iterations by explicit metadata, node hierarchy, direct node matching, or timestamp fallback.

Important implication: a phase-1 worklist should get useful inspect/topology/timeline behavior from explicit `pam.worklist.*` lifecycle events, with metadata on loop events and observations used for enrichment and compatibility. A dedicated worklist watcher is optional and can wait until after core semantics are stable.

## Existing standard program surface

Confirmed in `packages/pam/src/programs/standardPrograms.ts`:

- Built-in `std.ralph.loop` calls `runRalphLikePamLoop(...)`.
- Built-in `std.rlm.workspace` calls `runRlmWorkspace(...)`.

Confirmed in `packages/pam/src/programs/runner.ts`:

- Standard behavior programs receive a program-bound `ctx.flow`.
- Flow IR uses `executeFlowProgramIR(...)`.
- Trusted TypeScript programs append their own ProgramRun terminal events; standard behavior programs generally depend on their runner/flow behavior.

Important implication: `runRlmWorkspace(...)` can remain the compatibility API used by `std.rlm.workspace`, but its internals should delegate scheduling to `pamWorklist(...)`.

## Summary: primitive-composition interpretation

Current system in primitive-composition terms:

```text
pamLoop
  = typed reducer abstraction
  = implemented over flow.loop
  = uses flow.observe / flow.checkpoint for optional side effects

Ralph-like loop
  = opinionated profile over pamLoop
  = linear item stream: iteration 0, iteration 1, ...
  = checklist/reflection/checkpoint semantics live in profile

RLM workspace
  = bespoke FIFO frontier scheduler
  = directly uses kernel budget/control/context/session/observation services
  = mixes generic scheduling with RLM-specific item/context/session semantics
```

Desired target:

```text
durable worklist/frontier primitive
  = explicit event-sourced item lifecycle: enqueue, start/claim, complete, fail, skip
  = source of truth for frontier/topology/status projection

pamWorklist
  = typed dynamic frontier abstraction composed from durable worklist primitive + pamLoop/flow.loop
  = owns generic scheduling policy, typed map/run/expand/reduce callbacks, depth/fanout/call limits, and projection enrichment

RLM workspace
  = opinionated profile over pamWorklist
  = owns RLM item prompts/payloads, context-handle semantics, fresh child session defaults, rlm* budget counter names, legacy RLM projection metadata
```
