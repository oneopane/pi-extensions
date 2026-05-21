# Evidence

## Required repository checks

- Repo root verified by `pwd` and VCS root commands: `/Users/oneopane/Documents/code/pi-extensions`.
- `docs/plans/` exists.
- `docs/plans/pam-loop-live-view/` existed and matched this topic; prior files were exploratory notes.

## Repository/package constraints

| Claim | Evidence |
|---|---|
| Monorepo for Pi extensions/support packages | `AGENTS.md`, sections 1 and 3 |
| PAM owns durable typed runtime/orchestration | `AGENTS.md`, architectural boundaries; `packages/pam/AGENTS.md`, sections 1–2 |
| Shared remains headless; Improvement Kit remains generic | `AGENTS.md`, section 4 |
| Testing should be deterministic and package-local while iterating | `TESTING.md`, sections 1, 3, 5, 13 |

## `pamLoop(...)` and flow runtime

| Claim | Evidence |
|---|---|
| `PamLoopIterationRecord` stores loop/iteration/node/state/result metadata | `packages/pam/src/std/pamLoop.ts`, `PamLoopIterationRecord` |
| `PamLoopResult` includes `programRunId`, status, iterations, state/output/history/checkpoints/observations | `packages/pam/src/std/pamLoop.ts`, `PamLoopResult` |
| `pamLoop(...)` delegates to `FlowRuntime.loop(...)` | `packages/pam/src/std/pamLoop.ts`, `pamLoop(...)` calls `options.flow.loop(...)` |
| `pamLoopAgentRunner(...)` calls a flow agent and converts result | `packages/pam/src/std/pamLoop.ts`, `pamLoopAgentRunner(...)`, `flowCallToProgramResult(...)` |
| Iteration context exposes `nodeId` and `nodeRunId` | `packages/pam/src/flow.ts`, `LoopIterationContext<T>` |
| Flow loop creates `loop.iteration` NodeRuns and events | `packages/pam/src/flow.ts`, `FlowRuntimeImpl.loop(...)`, `startNodeRun(nodeRunId, "loop.iteration", ...)`, `pam.loop.iteration_started`, `pam.loop.iteration_completed` |
| Agent calls record session bindings when SDK result has session refs | `packages/pam/src/flow.ts`, `FlowCall.start()`, `recordAgentSession(...)` |
| Spawns record session bindings | `packages/pam/src/flow.ts`, `FlowRuntimeImpl.spawnNow(...)`, `DurableSessionContextService.selectAgentSession(...)` |

## Durable projections

| Claim | Evidence |
|---|---|
| ProgramRun, NodeRun, Checkpoint, Observation, AgentSessionBinding projection fields exist | `packages/pam/src/kernel/runtime/types.ts`, `ProgramRunProjection`, `NodeRunProjection`, `CheckpointProjection`, `ObservationEnvelopeProjection`, `AgentSessionBindingProjection` |
| Parent node support exists in projections | `packages/pam/src/kernel/runtime/types.ts`, `NodeRunProjection.parentNodeRunId` and `childNodeRunIds`; `packages/pam/src/kernel/runtime/projectors.ts`, `parentNodeRunId(...)`, `updateNodeRun(...)` |
| Session binding projection has `sessionFile` and metadata | `packages/pam/src/kernel/runtime/types.ts`, `AgentSessionBindingProjection`; `packages/pam/src/kernel/runtime/projectors.ts`, `addSessionBinding(...)` |
| Session selection writes `pam.agent_session.selected` with session path/file and metadata | `packages/pam/src/kernel/runtime/sessionContext.ts`, `DurableSessionContextService.selectAgentSession(...)` |
| `pamLoopProjectionSections(...)` derives loop status/work items/checkpoints/observations/budget/artifacts/child refs | `packages/pam/src/services/projections.ts`, `pamLoopProjectionSections(...)` |
| ProgramRun inspector includes nodes/checkpoints/budgets/context/observations/sessions/events | `packages/pam/src/services/projections.ts`, `projectProgramRunObject(...)` |

## Current UI/commands

| Claim | Evidence |
|---|---|
| `/pam` registers command argument completions | `packages/pam/src/registerUi.ts`, `pi.registerCommand("pam", { ..., getArgumentCompletions: getPamArgumentCompletions, ... })` |
| `/pam monitor` accepts ProgramRun refs but opens generic inspector | `packages/pam/src/registerUi.ts`, `handleMonitor(...)` calls `openPamObjectInspector(...)` |
| `/pam dashboard` opens custom dashboard modal | `packages/pam/src/registerUi.ts`, `handleDashboard(...)`; `packages/pam/src/ui/dashboardView.ts`, `openPamDashboardModal(...)` |
| Program monitor is a thin projection wrapper | `packages/pam/src/ui/programMonitorView.ts`, `programMonitorProjection(...)` |
| Dashboard has custom TUI, live polling, refresh de-overlap, dispose | `packages/pam/src/ui/dashboardView.ts`, `PamDashboardModal`; `packages/pam/test/dashboard-manual-ui.test.ts` |
| Current monitor tests expect projection sections and session binding summaries | `packages/pam/test/program-monitor.test.ts` |

## Autocomplete/help

| Claim | Evidence |
|---|---|
| PAM completion cache reads runtime state and durable index | `packages/pam/src/ui/completions.ts`, `refreshPamCompletionCache(...)` |
| Active work refs currently include run/invocation/programRun/agentSessionBinding | `packages/pam/src/ui/completions.ts`, `activeWorkRefs()` |
| PAM command metadata is centralized | `packages/pam/src/ui/commandMetadata.ts`, `PAM_TOP_LEVEL_COMMANDS`, `PAM_DETAILED_COMMANDS`, `pamCommandByName(...)`, `formatPamCommandHelp(...)` |

## Pi APIs

| Claim | Evidence |
|---|---|
| Slash command argument completions are supported | `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`, `pi.registerCommand(... getArgumentCompletions ...)` |
| Custom autocomplete providers exist | same docs, `ctx.ui.addAutocompleteProvider(...)` section |
| Custom UI components and overlays exist | same docs, `ctx.ui.custom(...)`; `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/tui.md`, custom components/overlays sections |
| Custom components should use callback theme and request render after state changes | `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/tui.md`, key rules |

## Session transcript evidence

| Claim | Evidence |
|---|---|
| PAM stores session refs, not a private transcript store | `packages/pam/README.md`, Store and sessions section |
| Session parser can parse Pi JSONL session file | `packages/pam/src/sessionParser.ts`, `parsePiSession(...)` |
| Service helper can tail JSONL files and parse sessions | `packages/pam/src/services/sessions.ts`, `tailJsonlFile(...)`, `parseSessionService(...)` |

## Inferences and assumptions

| Inference | Status |
|---|---|
| One loop iteration can have multiple child sessions because `run(ctx)` is arbitrary | Assumption supported by arbitrary `PamLoopOptions.run(...)` and flow APIs |
| Current child call/spawn NodeRuns are not robustly parented to loop iteration NodeRuns | Confirmed gap from `FlowCall.start()`/`spawnNow(...)` not receiving iteration `nodeRunId`; `startNodeRun(...)` supports parentage but call sites do not pass it |
| Session streaming may need file tailing rather than a direct Pi stream API | Assumption; docs confirm session file refs and custom UI, but no dedicated transcript stream API was verified |
