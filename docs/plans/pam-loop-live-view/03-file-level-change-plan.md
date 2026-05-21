# 03 — File-level change plan

## Runtime/projection files

### `packages/pam/src/flow.ts`

Expected changes:

- Add minimal execution-scope tracking so a `flow.call(...)` or `flow.spawn(...)` performed inside `FlowRuntime.loop(...)` can record `parentNodeRunId` of the current iteration NodeRun.
- Ensure child `pam.flow.node_started` events for call/spawn include `parentNodeRunId` when known.
- Ensure `recordAgentSession(...)` / `spawnNow(...)` add optional metadata for loop grouping when in a `pamLoop` iteration context.
- Preserve event compatibility: add fields, do not rename existing event types or payload keys.

Review carefully:

- `LoopIterationContext<T>`
- `FlowRuntimeImpl.loop(...)`
- `FlowCall.start()`
- `FlowRuntimeImpl.recordAgentSession(...)`
- `FlowRuntimeImpl.spawnNow(...)`
- `FlowRuntimeImpl.startNodeRun(...)`

### `packages/pam/src/std/pamLoop.ts`

Expected changes:

- Pass loop-kind/iteration scope metadata into `flow.loop(...)` or a new flow scope helper if implemented in `flow.ts`.
- Keep `PamLoopIterationRecord` shape backward-compatible.
- Avoid changing reducer semantics.

Important symbols:

- `PamLoopIterationRecord`
- `PamLoopResult`
- `pamLoop(...)`
- `pamLoopAgentRunner(...)`

### `packages/pam/src/kernel/runtime/types.ts`

Expected changes:

- Ideally none required for additive metadata; `AgentSessionBindingProjection.metadata?: Json` and `NodeRunProjection.parentNodeRunId` already exist.
- Add typed helper interfaces only if the implementation wants explicit `PamLoopSessionMetadata` types.

### `packages/pam/src/kernel/runtime/projectors.ts`

Expected changes:

- Likely no schema migration needed.
- Verify parent-child edges are populated when new `parentNodeRunId` fields appear.
- Verify `AgentSessionBindingProjection.metadata` preserves loop metadata.

## Loop watcher services/UI files to add

### `packages/pam/src/ui/loopWatchModel.ts` (new)

Purpose:

- Build `LoopWatchModel` from durable execution index and session parser/tail data.
- Filter active/recent `pamLoop` ProgramRuns for picker/autocomplete/dashboard.
- Implement deterministic iteration-to-session grouping.

Suggested exports:

- `listPamLoopRuns(serviceCtx, options)`
- `buildLoopWatchModel(serviceCtx, programRunId)`
- `isPamLoopProgramRun(index, run)`
- `formatLoopCompletionDescription(modelOrSummary)`

### `packages/pam/src/ui/loopWatcherView.ts` (new)

Purpose:

- Custom TUI component and opener for `/pam loop watch`.
- Render transcript-first view and state toggle.
- Poll durable model/session tail with refresh de-overlap and dispose cleanup.
- Fallback to text notification if custom UI is unavailable.

Suggested exports:

- `PamLoopWatcherModal`
- `openPamLoopWatcher(pi, ctx, serviceCtx, programRunId)`

### `packages/pam/src/ui/loopPickerView.ts` (new)

Purpose:

- Custom TUI picker for `/pam loop`.
- Uses same loop summary model as autocomplete/dashboard.
- Returns action: watch/inspect/timeline/state.

Suggested exports:

- `PamLoopPickerModal`
- `openPamLoopPicker(pi, ctx, serviceCtx)`

## Command/completion files

### `packages/pam/src/registerUi.ts`

Expected changes:

- Import loop picker/watcher openers.
- Add `handleLoop(args, ctx)` with subcommands:
  - no args: picker/list fallback
  - `list`: text rows
  - `watch <programRun-ref-or-id>`: watcher
- Route `dispatchPam(...)` group `loop` to `handleLoop(...)`.
- Consider registering `/pam:loop` as a direct alias only after MVP is stable.
- Do not change `/pam monitor` behavior except possibly a future explicit hint/action.

### `packages/pam/src/ui/completions.ts`

Expected changes:

- Extend `CompletionCache` with active/recent loop entries or derive them from durable refs.
- Add `loop` subcommand completion:
  - `/pam loop <tab>` -> `watch`, `list`.
  - `/pam loop watch <tab>` -> `programRun:<id>` loop refs first.
- Completion descriptions include status, iteration count, and item/task summary when available.

### `packages/pam/src/ui/commandMetadata.ts`

Expected changes:

- Add top-level `loop` metadata.
- Add detailed commands for `loop watch` and `loop list`.
- Include examples and refs.

## Dashboard files

### `packages/pam/src/ui/dashboardView.ts`

Expected changes:

- Add `activeWork` section to `DashboardSectionId` and `SECTIONS`.
- Extend `DashboardAction` with `{ kind: "watch-loop"; ref: PamObjectRef }` or route by row action.
- Extend `DashboardRow` with optional action kind to distinguish loop watcher from generic inspect.
- Update `loadDashboardData(...)` to include active/recent work rows from loop model and existing object projections.
- Update help/footer text and shortcuts.
- Route loop rows to `openPamLoopWatcher(...)` in `openPamDashboardModal(...)`.

## Existing monitor/projection files

### `packages/pam/src/ui/programMonitorView.ts`

Expected changes:

- No MVP functional change required.
- Optional future: include a hint/action when `programMonitorProjection(...)` detects `pamLoop` sections.

### `packages/pam/src/services/projections.ts`

Expected changes:

- Keep `pamLoopProjectionSections(...)` as the source for state/projection summaries.
- Optional: add a `watch-loop` `PamObjectAction` for `programRun` refs that are `pamLoop`, if action infrastructure can route it cleanly.

## Tests

### `packages/pam/test/loop-watch-model.test.ts` (new)

Covers:

- Detecting `pamLoop` ProgramRuns.
- Iteration rows from `pam.loop.iteration_completed`.
- Session grouping by explicit metadata and node parentage.
- Missing session fallback.
- Completed/historical model.

### `packages/pam/test/loop-watcher-ui.test.ts` (new)

Covers:

- Width-safe render at narrow/wide widths.
- State toggle.
- Follow toggle and new iteration selection.
- Polling refresh de-overlap and dispose clearing timers.
- Multiple sessions per iteration selection.

### `packages/pam/test/completions.test.ts`

Add tests for `/pam loop`, `/pam loop watch`, and loop-prioritized descriptions.

### `packages/pam/test/dashboard-manual-ui.test.ts`

Extend dashboard tests for Active Work section and watch-loop routing while preserving existing dashboard/manual behavior.

### `packages/pam/test/program-monitor.test.ts`

Keep existing expectations that monitor remains projection-based. Add a regression if needed to prove `/pam monitor programRun:<id>` still opens generic inspector semantics.
