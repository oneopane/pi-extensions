# Evidence

This file separates confirmed code/documentation facts from design conclusions.

## Confirmed code and documentation evidence

| Claim | Evidence | Confidence |
|---|---|---|
| PAM is a Pi-native, typed, durable, role-neutral TypeScript agent runtime and composition SDK. | `packages/pam/README.md`, opening section. | High |
| PAM core intentionally avoids semantic roles and special-cased workflow APIs where possible. | `packages/pam/README.md`, “PAM core intentionally does not provide semantic roles...” and `packages/pam/AGENTS.md`. | High |
| Durable work is organized into kernel primitives, standard behaviors, and userspace. | `packages/pam/docs/durable-behaviors.md`, “PAM now has three layers for durable work”. | High |
| Standard behaviors are ordinary durable programs, not privileged runtime modes. | `packages/pam/docs/durable-behaviors.md`, standard behavior layer description. | High |
| FlowRuntime exposes call/spawn/await/send/chain/parallel/loop/checkpoint/observe/pause/resume/cancel/thread/forkFrom. | `packages/pam/src/flow.ts`, `FlowRuntime` interface. | High |
| `FlowRuntimeImpl.loop(...)` emits loop iteration NodeRuns and loop iteration events. | `packages/pam/src/flow.ts`, `FlowRuntimeImpl.loop`. | High |
| `FlowRuntimeImpl.loop(...)` consumes `loopIterations` budget through durable budget service. | `packages/pam/src/flow.ts`, `startNodeRun(...)` branch for `nodeType === "loop.iteration"`. | High |
| `createFlow()` ProgramRuns enforce terminal invariants by rejecting later node work after terminal emission. | `packages/pam/src/flow.ts`, `ensureProgramRunStarted()`; documented in `packages/pam/docs/durable-behaviors.md` migration notes. | High |
| Flow IR node kinds currently do not include `worklist`. | `packages/pam/src/kernel/flow-ir/nodes.ts`, `FlowNodeKind` union and `FLOW_NODE_KINDS`. | High |
| Flow IR supports `map`, `reduce`, and bounded `loop`, but not dynamic child enqueue/frontier semantics. | `packages/pam/src/kernel/flow-ir/nodes.ts`; `packages/pam/src/kernel/flow-ir/executor.ts`. | High |
| Durable projections are rebuilt from events into ProgramRun, NodeRun, budget, context, observation, and session binding projections. | `packages/pam/src/kernel/runtime/types.ts`; `packages/pam/src/kernel/runtime/projectors.ts`, `buildDurableExecutionIndex(...)`. | High |
| There is currently no explicit durable worklist/frontier lifecycle primitive or `pam.worklist.*` event family. | Required-file review of `packages/pam/src/kernel/runtime/types.ts`, `packages/pam/src/kernel/runtime/projectors.ts`, and `packages/pam/src/std/rlmWorkspace.ts`; RLM currently uses observations and manual queue state. | High |
| `pamLoop(...)` is a typed reducer loop over `flow.loop(...)`. | `packages/pam/src/std/pamLoop.ts`, `pamLoop(...)` calls `options.flow.loop(...)`. | High |
| `pamLoop(...)` supports schemas at input/state/workItem/programInput/programOutput/output boundaries and maps schema failures to `output_invalid`. | `packages/pam/src/std/pamLoop.ts`, `PamLoopOptions`, `PamLoopSchemaValidationError`, `parseWithSchema(...)`, `loopError(...)`. | High |
| Ralph-like loop is already a profile over `pamLoop(...)`. | `packages/pam/src/std/ralphProfile.ts`, `runRalphLikePamLoop(...)`. | High |
| Legacy `runRalphLikeLoop(...)` delegates to the Ralph profile. | `packages/pam/src/std/autonomousLoop.ts`, `runRalphLikeLoop(...)`. | High |
| Recursive Ralph helpers spawn child ProgramRuns and reduce observations; this is durable subtree composition, not call-stack recursion. | `packages/pam/src/std/recursiveLoop.ts`, `spawnRecursiveRalphChildLoop(...)`, `reduceChildLoopObservations(...)`, `cancelRecursiveLoopSubtree(...)`. | High |
| Current RLM workspace directly uses kernel services. | `packages/pam/src/std/rlmWorkspace.ts`, imports and use of `DurableBudgetService`, `DurableObservationService`, `DurableRuntimeControlService`, `DurableSessionContextService`. | High |
| Current RLM processes a FIFO queue/frontier of `RlmWorkItem`s. | `packages/pam/src/std/rlmWorkspace.ts`, `queue` initialization and `while (queue.length && processed < maxCalls)`. | High |
| Current RLM limits include `maxDepth`, `maxCalls`, and `maxFanout`. | `packages/pam/src/std/rlmWorkspace.ts`, `runRlmWorkspace(...)`. | High |
| Current RLM item IDs are `root` and `${parentId}.${index + 1}` for children. | `packages/pam/src/std/rlmWorkspace.ts`, `queue` seed and `childItemId(...)`. | High |
| Current RLM emits `std.rlm.step` NodeRuns. | `packages/pam/src/std/rlmWorkspace.ts`, manual `pam.flow.node_started` with `nodeType: "std.rlm.step"`. | High |
| Current RLM creates context handles and peeks context per item. | `packages/pam/src/std/rlmWorkspace.ts`, `createContextHandle(...)` and `peekContext(...)`. | High |
| Current RLM selects fresh child sessions by default. | `packages/pam/src/std/rlmWorkspace.ts`, `defaultRlmChildSessionSelection(options.agentId)`; `packages/pam/src/kernel/runtime/sessionContext.ts`, `defaultRlmChildSessionSelection(...)`. | High |
| Current RLM records frontier/completed/failed/skipped observations with RLM metadata. | `packages/pam/src/std/rlmWorkspace.ts`, `rlmMetadata(...)` and observation calls. | High |
| `projectRlmWorkspace(...)` rebuilds RLM workspace state from observations, not a stored tree. | `packages/pam/src/std/rlmWorkspace.ts`, `projectRlmWorkspace(...)` scans `index.observationsById`. | High |
| Projection service has specialized `PamLoop` and `RLM` sections. | `packages/pam/src/services/projections.ts`, `pamLoopProjectionSections(...)`, `rlmProjectionSections(...)`, `specializedProgramRunSections(...)`. | High |
| Built-in `std.rlm.workspace` calls `runRlmWorkspace(...)`. | `packages/pam/src/programs/standardPrograms.ts`, `standardProgramDefinitions()`. | High |
| Current docs state RLM still accepts trusted TypeScript callbacks and a model-authored typed step DSL is deferred. | `packages/pam/docs/durable-behaviors.md`, explicit deferrals. | High |

## User decisions confirmed in prompt/handoff

| Decision | Evidence | Confidence |
|---|---|---|
| RLM recursion should be expressible in terms of general flow primitives. | User prompt and prior-session handoff. | High |
| Factor RLM into generic durable dynamic work scheduling plus RLM-specific semantics. | User prompt and prior-session handoff. | High |
| Do not add `flow.recursive(...)`. | User prompt and prior-session handoff. | High |
| Prefer `worklist` / `frontier`, with slight preference for `worklist`. | User prompt and prior-session handoff. | High |
| `pamWorklist(...)` should compose an explicit durable frontier primitive with a loop driver, rather than hiding the frontier only inside `pamLoop` state. | User clarification in this session. | High |
| `pamLoop` / `flow.loop` should remain the safe repeated-turn driver for `pamWorklist(...)`. | User clarification plus existing `pamLoop`/`flow.loop` architecture. | High |
| Make RLM an opinionated profile over generic worklist. | User prompt and prior-session handoff. | High |
| Consider `flow.worklist(...)` and Flow IR `worklist` later or as adjacent conveniences. | User prompt and prior-session handoff. | High |
| Worklist projections should be rebuilt from explicit durable lifecycle events, with metadata as enrichment/fallback, not stored as a mutable tree. | User prompt, prior-session handoff, and clarification in this session. | High |
| Generic metadata should include worklist ID, item ID, parent, depth, ordinal, status, nodeRunId, optional context/session IDs, and child IDs. | User prompt and prior-session handoff. | High |

## Inferred conclusions

| Conclusion | Basis | Confidence |
|---|---|---|
| `DurableWorklistService` should live in `packages/pam/src/kernel/runtime/`, while `pamWorklist(...)` should live in `packages/pam/src/std/`. | User clarification asks for an explicit primitive; existing durable services live under `src/kernel/runtime/**`, while typed standard behaviors live under `src/std/**`. | High |
| `pamWorklist(...)` should be exported from `packages/pam/src/sdk/index.ts`. | `pamLoop`, Ralph, recursive helpers, and RLM helpers are currently exported there. | High |
| Phase 1 should avoid `FlowRuntime.worklist(...)`. | `flow.ts` is lower-level; `src/std/**` imports from `flow.ts`; adding a wrapper from `flow.ts` to `std` risks layering/cycles. | Medium-high |
| Flow IR `worklist` should be deferred. | IR lacks dynamic-frontier contracts today; typed worklist semantics should stabilize first. | High |
| RLM migration may need explicit worklist events plus dual metadata and possibly temporary dual NodeRuns. | Existing RLM projections/tests rely on `metadata.rlmWorkspace`; topology expectations may include `std.rlm.step`; generic projection should use `pam.worklist.*` events. | Medium-high |

## Assumptions to validate during implementation

| Assumption | Validation path |
|---|---|
| `pamWorklist(...)` can express all current RLM success/exhaustion/failure cases without changing public RLM API. | Port `rlm-workspace.test.ts` after generic tests pass. |
| Generic worklist projections can be rebuilt from explicit `pam.worklist.*` lifecycle events, with loop/observation metadata only as enrichment. | Add `DurableWorklistService` and `projectPamWorklist(...)` tests using a fresh `DurableExecutionIndex`. |
| ProgramRun terminal events can remain compatible during RLM migration. | Add tests asserting exactly one terminal event and correct terminal status. |
| `loop.iteration` NodeRuns are acceptable scheduling-turn boundaries when paired with explicit worklist lifecycle events. | Validate projection/topology UX; if not, use temporary RLM dual-node compatibility. |
