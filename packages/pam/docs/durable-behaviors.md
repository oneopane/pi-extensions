# Durable PAM behaviors and examples

PAM now has three layers for durable work:

- **Kernel primitives** (`src/kernel/**`): execution events, durable logs, ProgramRun/NodeRun projections, checkpoints, budgets, context handles, observations, and runtime control services.
- **Standard behaviors** (`src/std/**`, exported from `src/sdk/index.ts`): generic `pamLoop` reducers, generic `pamWorklist` dynamic frontiers, Ralph-like profiles, recursive Ralph-like child loops, and RLM workspaces. These are ordinary durable programs, not privileged runtime modes.
- **Userspace** (`examples/**`, project `.pi/pam/**` definitions): concrete agents, policies, prompts, and project-specific programs.

## Durable kernel primitive example

`examples/flows/durable-behaviors.ts` includes `durableKernelProgramExample()`, which manually appends a ProgramRun and NodeRun, records an observation, creates a checkpoint, and rebuilds a durable index.

Use this style for low-level integrations that need direct control over event IDs, causality, or checkpoint state.

## Generic pamLoop example

`pamLoopExample()` uses `pamLoop(...)` from the public SDK over `createFlow(...)`. The helper models the durable loop as typed input → state → work item → program input → program output → explicit reducer → final output. It delegates iteration execution to `flow.loop(...)`, so operators still see normal `ProgramRun`, `loop.iteration` `NodeRun`, budget, checkpoint, observation, topology, and timeline projections.

Use `pamLoop(...)` for new iterative orchestration when the reducer/state/work-item shape is project-specific. Use optional schemas to validate input, state, work items, program inputs, program outputs, and final output at durable boundaries.

## Generic pamWorklist example

`pamWorklist(...)` models durable dynamic frontier work: seed items are recorded with explicit `pam.worklist.*` lifecycle events, each loop turn starts/completes/fails/skips one item, and item results can enqueue children. The combinator composes the worklist lifecycle primitive with the normal `pamLoop(...)` / `flow.loop(...)` turn driver, so operators can inspect ProgramRuns, loop iteration NodeRuns, worklist topology, observations, checkpoints, budgets, context handles, and timelines from the event log.

Use `pamWorklist(...)` for decomposition, crawlers, search, or map-expand-reduce workflows where each item can change the future frontier. The canonical topology comes from `pam.worklist.created`, `pam.worklist.item_enqueued`, `pam.worklist.item_started`, `pam.worklist.item_completed`, `pam.worklist.item_failed`, and `pam.worklist.item_skipped`; observation metadata under `metadata.pamWorklist` is enrichment/fallback, not the source of truth.

## Ralph-like loop profile

`ralphLikeLoopExample()` uses the existing `runRalphLikeLoop()` compatibility API. Built-in `std.ralph.loop` is now implemented as a Ralph profile over `pamLoop(...)`; the standalone compatibility helper remains available for legacy callers and recursive helpers while migration continues. Ralph behavior records:

- `pam.program_run.started/completed`
- generic `loop.iteration` NodeRuns from both the profile and the `runRalphLikeLoop()` compatibility wrapper
- per-iteration checkpoints
- observation envelopes
- budget consumption

Pause, resume, cancel, and checkpoint actions exposed by `/pam inspect programRun:<id>` route through runtime services and append durable events.

## Recursive loop example

`recursiveRalphExample()` demonstrates a parent loop spawning a child ProgramRun with inherited durable context. Child observations are reduced into a parent observation. Subtree cancellation remains runtime-backed.

## RLM workspace example

`rlmWorkspaceExample()` uses `runRlmWorkspace()` to process a frontier of typed work items. RLM is now an opinionated profile over `pamWorklist(...)`: generic scheduling/topology is recorded by `pam.worklist.*` events while RLM-specific context/session/budget observations remain profile behavior. Each item gets:

- generic worklist lifecycle events plus a compatibility `std.rlm.step` NodeRun
- a fresh child session binding by default
- a context handle and context-read budget event
- frontier/completion observations
- fanout/depth/call budget accounting

Inspect with:

```text
/pam inspect programRun:example-rlm-program
/pam topology programRun:example-rlm-program
/pam timeline programRun:example-rlm-program
```

## SDK and program-authoring guidance

Use a durable program when the behavior is orchestration: loops, fanout, multi-agent review/test cycles, Ralph-like iteration, RLM workspace decomposition, checkpointed long-running work, or any controller whose value is the control flow rather than a reusable model persona. Use a typed agent when the artifact is a reusable capability with a stable prompt/persona and typed input/output.

For custom iterative orchestration, prefer writing or generating a program against the SDK/standard behaviors and running it as a durable `ProgramRun`. Do not model a one-off controller as a temporary agent merely to get execution. The operator-facing flow is now direct: write/generate a program file, submit the path or manifest, collect typed inputs, start a `ProgramRun`, and open the live inspection view.

Prefer the public SDK exports for normal programs:

```ts
import {
  pamLoop,
  pamWorklist,
  runRalphLikeLoop,
  spawnRecursiveRalphChildLoop,
  runRlmWorkspace
} from "../src/sdk";
import { InMemoryPamExecutionLog } from "../src/kernel";
```

Use kernel exports directly only when you are building a runtime integration, custom log backend, or low-level test fixture. Program authors should keep durable state in events and refs:

- identify long-running work with a stable `programRunId`;
- identify step execution with stable `nodeRunId`s;
- put large/raw outputs in artifacts or context refs, not observation bodies;
- create checkpoints only at safe boundaries;
- use typed callbacks or validated Flow IR/DSL lowering for generated behavior, never arbitrary generated JS/Python execution.

`executeFlowProgramIR()` validates structure, performs a lightweight output-schema typecheck for static `final` nodes, supports explicit policy checks (`allowedTargets`, `deniedTargets`, node-kind allow/deny lists, session-mode limits, node/loop/parallel bounds), and routes durable primitives through runtime services for control, budget, session binding, context handles, observations, branch decisions, and loop iteration events. Flow IR `send` uses a separate `executeSend` hook rather than `executeCall`; integrations should back that hook with `sendMessageService()` when durable inbox persistence is desired. Dynamic callback outputs from `call`, `send`, `context`, `map`, and `reduce` remain integration-provided values; callers that use Flow IR as a model-authored/generated-behavior boundary must validate those dynamic outputs at the callback/service boundary until full dataflow type inference is added.

Current standard behavior exports include `pamLoop`, `pamWorklist`, Ralph profile/compatibility helpers, recursive Ralph helpers, and `runRlmWorkspace`. They remain **trusted TypeScript callback APIs**, not model-authored code execution surfaces. `flow.worklist(...)` and Flow IR `worklist` remain deferred; `pam.std.rlm.mapReduceContext`, `pam.std.review.implementWithReview`, and `pam.std.debug.investigateFailure` are explicitly outside this MVP/export surface and remain planned behavior-library additions, not implemented exports.

First-class custom program UX is now available for the initial runtime slice. Use `/pam run program <id|--path path>`, `/pam registry programs`, `/pam registry show program <id>`, `/pam browse program`, `/pam monitor programRun:<id>`, and `/pam resume <ref> <message>`. The command layer includes schema-derived JSON input forms, generic ref picking, and a `/pam action` foundation. Hardened live pause/steer/jump-in continuation remains deferred; resume targets stored normal Pi sessions only when safe.

## UI commands and object refs

Durable runs are inspectable through the existing `/pam` object commands:

```text
/pam inspect programRun:<id>
/pam inspect nodeRun:<id>
/pam inspect checkpoint:<id>
/pam inspect budgetLedger:<id>
/pam inspect contextHandle:<id>
/pam inspect observation:<id>
/pam inspect agentSessionBinding:<id>
/pam topology programRun:<id>
/pam timeline programRun:<id>
/pam lineage observation:<id>
```

Autocomplete and `/pam browse` include durable object refs projected from execution events. ProgramRun controls such as checkpoint, pause, resume, and cancel are runtime-backed actions that append durable events. Resume is labeled as **Mark resumed (event-only)** in object actions: it records checkpoint/frontier metadata and returns the ProgramRun to the running control state, but it does not reconstruct or continue a suspended JavaScript/Ralph/RLM stack.

## Agent executor policy

Background execution prefers a discovered PAM daemon by default. Set `PAM_DAEMON_ENDPOINT` or `PAM_EXECUTOR_DAEMON_ENDPOINT` to force a specific daemon endpoint; set `PAM_EXECUTOR=detached` (or `local`/`off`) to use the detached compatibility runner. If no daemon is discoverable, the discovering executor falls back to detached execution so existing local/test workflows continue to work.

`pam_call_agent` remains a blocking/direct-response API. With `queuePolicy: "enqueue"`, the call is first admitted through the background queue/spawn executor and then blocks on `pam_await_agent` for the queued result; use `pam_spawn_agent` when a durable handle should be returned immediately instead.

`target: "fork"` requires `parentInvocationId` so PAM can attach durable fork lineage to a source invocation. Forked invocations receive a distinct fork session ref and do not reuse the parent session path. This preserves the intended one-live-writer shape at the metadata/session-ref layer while leaving richer SDK entry/leaf fork APIs as adapter-level hardening when available.

Daemon live interrupt/resume behavior is currently claim-routed. A soft interrupt under the daemon records/routes intent and may return `effective: true` when a live active claim is present, but actual SDK `abort()` delivery is not implemented at the worker-control seam yet. Daemon resume starts a linked blocking reuse invocation; true live `followUp`/`steer` injection remains follow-up work.

The active session registry (`src/core/executor/activeSessionRegistry.ts`) is a best-effort JSON read/modify/write guard for one-live-writer safety, not a transactional lock. Use SQLite/locked-write hardening before relying on it as a cross-process transaction boundary.

SQLite-backed storage/projections are available with `PAM_STORE_BACKEND=sqlite` or by constructing `SqliteMeshStoreBackend` directly. The backend stores a transactional state snapshot, projection tables for runs/tasks/invocations/backgrounds/attention, execution-event indexes, artifact/manifest indexes, and supports JSON-store migration via `migrateJsonStoreToSqlite()`.

## Migration notes

Existing userspace agents, policies, composite examples, service barrels, SDK barrels, and `/pam` command names remain compatible. `createFlow()` ProgramRuns now follow an immutable terminal invariant: after a runtime emits `pam.program_run.completed`, `pam.program_run.failed`, or cancellation, later node work on the same `FlowRuntime` is rejected instead of reopening the completed ProgramRun. Use `flow.chain()`, `flow.parallel()`, or `flow.loop()` to group multiple pieces of work into one ProgramRun, or create a new `createFlow()` runtime for later independent work. During migration:

- keep legacy Mesh/state behavior at public boundaries;
- add durable ProgramRun/NodeRun events alongside legacy flow graph snapshots where compatibility requires both;
- avoid reusing a terminal `createFlow()` runtime for additional work; group intended multi-step work before terminal emission or create a fresh runtime;
- migrate examples toward standard behaviors for long-running loops and workspace decomposition;
- record any future legacy test quarantine in `docs/pam_rlm_ralph_test_quarantine.md` with replacement coverage.

## UI projection contract

Durable object UI is projection-only. Views like `/pam inspect`, `/pam topology`, `/pam timeline`, and `/pam lineage` rebuild from durable events and indexes. Pi custom entries are the local interactive durable runtime event source; custom messages are only compact model-visible/UI summaries. TUI state is never runtime state, and mutating controls append durable events through runtime services.

## Explicit deferrals

The current durable slice records checkpoint/frontier state and resumes control state at safe boundaries, but full continuation entrypoints that reconstruct and continue Ralph/RLM/worklist work from checkpoints are deferred. The Flow IR executor is available as a validated and policy-checkable substrate for integrations, but `createFlow()` and all standard behaviors have not fully migrated to Flow IR lowering. RLM still accepts trusted TypeScript callbacks; a model-authored typed step DSL is deferred.

Cross-session ProgramRun stitching across coordinator/worker/reviewer/tester Pi session files is explicitly outside this MVP. Current session binding events record session IDs/files/paths as durable metadata, and projectors expose those bindings, but no multi-session JSONL scanner/reconciler is shipped in this slice. Opt-in Pi `custom_message` emission for observation summaries is also deferred until the Pi session adapter can supply the required append/read/link metadata safely. Active steering of running ProgramRuns or invocations remains deferred; `/pam resume` is a stored-session follow-up path, not a live control injection.
