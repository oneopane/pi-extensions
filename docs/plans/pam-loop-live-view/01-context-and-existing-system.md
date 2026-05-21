# 01 — Context and existing system

## Repository and package constraints

Confirmed from `AGENTS.md` and `packages/pam/AGENTS.md`:

- This repo is a Bun/TypeScript monorepo for Pi extensions and support packages.
- PAM owns durable typed agent runtime/orchestration: agents, flows, policies, runs, ProgramRun/NodeRun, manifests, durable events, structured output, and UI/rendering patterns.
- `shared` must remain headless; Improvement Kit remains generic and must not receive PAM-specific orchestration.
- Runtime truth must remain durable. TUI state is view/cache state only.
- Storage compatibility matters: PAM supports SQLite defaults and preserves existing JSON stores.

Confirmed from `TESTING.md`:

- Prefer narrow deterministic tests first.
- For PAM changes, use targeted package tests and `bun run typecheck:pam`; broader `bun run test:local-gate` is the deterministic local gate for larger handoffs.
- Pilotty is appropriate only for terminal/UI smoke coverage with stable string assertions.

## Existing `pamLoop(...)` runtime

`packages/pam/src/std/pamLoop.ts` defines:

- `PamLoopIterationRecord<TState, TWorkItem, TProgramInput, TProgramOutput>` with `loopKind: "pamLoop"`, `iteration`, `nodeId`, `nodeRunId`, work item fields, `programInput`, `result`, `reduction`, `state`, `status`, `done`, `summary`, `error`, and `metadata`.
- `PamLoopResult<TState, TOutput>` with `programRunId`, `status`, `iterations`, `state`, `output`, `history`, `flowGraphRef`, `checkpointIds`, `observationIds`, and `error`.
- `pamLoop(...)`, which sets `programRunId = options.flow.flowId` and delegates iteration execution to `options.flow.loop(...)`.
- `pamLoopAgentRunner(...)`, which calls `ctx.flow.call(...).run()` and converts the result through `flowCallToProgramResult(...)`.

`packages/pam/src/flow.ts` defines the lower-level durable flow model:

- `LoopIterationContext<T>` exposes `index`, `nodeId`, `nodeRunId`, `previous`, and `history`.
- `FlowRuntime.loop(...)` creates per-iteration `loop.iteration` NodeRuns via `startNodeRun(...)`.
- It appends `pam.loop.iteration_started` and `pam.loop.iteration_completed` events with `programRunId`, `nodeRunId`, `nodeId`, and `iteration`.
- `FlowCall.start()` records session bindings through `recordAgentSession(...)` if the SDK result has a `sessionRef`.
- `FlowRuntimeImpl.spawnNow(...)` records session bindings through `DurableSessionContextService.selectAgentSession(...)`.

## Existing durable projections

`packages/pam/src/kernel/runtime/types.ts` defines projection shapes used by the proposed watcher:

- `ProgramRunProjection`: run status, root/node ids, checkpoint/context/observation/session ids, input/output/error.
- `NodeRunProjection`: `nodeRunId`, `programRunId`, `nodeId`, `nodeType`, optional `parentNodeRunId`, `childNodeRunIds`, invocation/manifest ids, input/output/error.
- `AgentSessionBindingProjection`: `bindingId`, `programRunId`, `nodeRunId`, `agentId`, `mode`, `sessionId`, `sessionFile`, `selectedAt`, metadata.

`packages/pam/src/services/projections.ts` already has `pamLoopProjectionSections(...)`, which derives:

- `PamLoop status`
- `PamLoop work items`
- `PamLoop checkpoints`
- `PamLoop observations`
- `PamLoop budget summary`
- `PamLoop artifact refs`
- `PamLoop child refs`

`projectProgramRunObject(...)` includes generic ProgramRun sections for nodes, checkpoints, budgets, context handles, observations, agent sessions, and recent durable events.

## Existing command/UI flows

`packages/pam/src/registerUi.ts` registers `/pam` with `getArgumentCompletions: getPamArgumentCompletions` and many direct aliases such as `/pam:dashboard` and `/pam:monitor`.

Current relevant handlers:

- `handleMonitor(...)` accepts `run`, `invocation`, `programRun`, and `agentSessionBinding` refs, then calls `openPamObjectInspector(...)`.
- `handleDashboard(...)` calls `refreshPamUi(...)` and `openPamDashboardModal(...)`.
- `dispatchPam(...)` routes top-level `/pam` subcommands.

`packages/pam/src/ui/programMonitorView.ts` is intentionally thin: `programMonitorProjection(...)` wraps `inspectPamObject(...)` and retitles the projection. It is not a streaming transcript view.

`packages/pam/src/ui/dashboardView.ts` is the main current custom TUI pattern:

- `PamDashboardModal` implements a width-safe custom component.
- It supports sections/tabs, row selection, live polling toggle, refresh de-overlap, disposal, and shortcuts for inspect/timeline/topology/lineage/policy.
- `openPamDashboardModal(...)` falls back to notification text when custom UI is unavailable.

## Existing autocomplete

`packages/pam/src/ui/completions.ts` provides:

- `refreshPamCompletionCache(...)`, which reads runtime state and durable execution index.
- `getPamCompletionCache(...)`.
- `getPamArgumentCompletions(...)`, which completes PAM subcommands and refs.
- `activeWorkRefs()`, currently returning `run`, `invocation`, `programRun`, and `agentSessionBinding` refs.

`packages/pam/src/ui/commandMetadata.ts` provides command metadata through `PAM_TOP_LEVEL_COMMANDS`, `PAM_DETAILED_COMMANDS`, `pamCommandByName(...)`, and `formatPamCommandHelp(...)`.

## Pi extension/TUI capabilities

Pi docs confirm:

- `pi.registerCommand(name, { handler, getArgumentCompletions })` supports slash-command argument completions.
- `ctx.ui.addAutocompleteProvider(...)` can layer custom autocomplete, but the MVP can use command argument completions.
- `ctx.ui.custom(...)` supports custom components and overlay mode.
- TUI docs advise using the theme passed to the custom component callback, requesting render after state changes, and disposing overlay components rather than reusing stale references.

## Confirmed gap

The runtime has durable iteration events and session bindings, but current evidence does **not** prove a robust parent-child causality edge from a `loop.iteration` NodeRun to child `call`/`spawn` NodeRuns created inside the loop body. `startNodeRun(...)` supports `parentNodeRunId` in detail/causality, and projectors build `childNodeRunIds`, but `FlowCall.start()` and `spawnNow(...)` currently start child nodes without receiving the enclosing loop iteration node id. The RFC therefore includes a minimal metadata/parentage improvement.
