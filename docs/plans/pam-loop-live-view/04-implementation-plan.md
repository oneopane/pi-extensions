# 04 — Atomic implementation plan

## Phase 0 — Guardrails

1. Read `AGENTS.md`, `TESTING.md`, `packages/pam/AGENTS.md`, and this RFC package.
2. Inspect current VCS state with `jj status` or `git status --short`.
3. Avoid touching unrelated user changes.
4. Keep implementation confined to PAM unless a test helper in shared support is clearly reusable and headless.

## Phase 1 — Durable loop/session model

1. Add tests that demonstrate the current grouping gap:
   - A `pamLoop(...)` iteration calls an agent.
   - The loop iteration NodeRun exists.
   - The child call/spawn session binding exists.
   - The binding cannot yet be robustly grouped by parentage/metadata.
2. Add a minimal execution-scope mechanism in `FlowRuntimeImpl`:
   - Enter scope when running a loop iteration body.
   - Child call/spawn node starts include `parentNodeRunId` when a current loop iteration scope exists.
   - Scope must unwind in `finally`.
3. Add optional loop metadata to session bindings for calls/spawns performed in a `pamLoop` iteration.
4. Update tests to assert:
   - child `NodeRunProjection.parentNodeRunId` equals iteration nodeRunId;
   - `AgentSessionBindingProjection.metadata` includes loop iteration metadata when applicable;
   - old events without metadata still project successfully.

## Phase 2 — Loop watch model service

1. Create `packages/pam/src/ui/loopWatchModel.ts`.
2. Implement `isPamLoopProgramRun(index, run)` using durable evidence:
   - `pam.loop.iteration_completed` with payload `loopKind: "pamLoop"`;
   - or ProgramRun output/history indicating `pamLoop` if present.
3. Implement active/recent loop listing:
   - active statuses first (`running`, `paused`, maybe `queued`);
   - then recent completed/failed/exhausted loops;
   - stable sort by updated timestamp descending.
4. Implement `buildLoopWatchModel(...)`:
   - load durable index from `executionLogForContext(ctx).read({ branch, eventTypePrefix: "pam." })`;
   - collect ProgramRun, iteration events, iteration NodeRuns, checkpoints, observations, sessions, budgets;
   - group sessions by explicit metadata, node parentage, direct node match, then timestamp fallback;
   - collect unmatched sessions separately or mark as `grouping: "unmatched"`.
5. Unit test all grouping modes with synthetic durable events.

## Phase 3 — Transcript tail service

1. Add a small read-only transcript helper, colocated with watcher/model or services:
   - accept `sessionFile`, max bytes/entries, active branch preference;
   - use existing `parseSessionService(...)` or `tailJsonlFile(...)`;
   - return bounded lines and parse warnings.
2. Do not create or mutate session files.
3. Unit test missing file, parse error, and bounded output.

## Phase 4 — Watcher UI

1. Create `packages/pam/src/ui/loopWatcherView.ts`.
2. Implement `PamLoopWatcherModal` with:
   - transcript/state modes;
   - selected iteration/session;
   - follow toggle;
   - refresh de-overlap;
   - dispose timer cleanup;
   - width-safe render.
3. Keybindings:
   - `S`: state/transcript toggle;
   - `T`: return timeline action or open timeline from wrapper;
   - `J/K` or arrows: iteration navigation;
   - `Tab`: cycle sessions within iteration;
   - `O`: inspector;
   - `R`: refresh;
   - `F`: follow on/off;
   - `q`/Esc: close.
4. Implement `openPamLoopWatcher(...)` wrapper:
   - custom UI overlay when available;
   - text fallback otherwise;
   - route returned actions to existing inspector/timeline/topology as appropriate.
5. Add UI tests following `dashboard-manual-ui.test.ts` patterns.

## Phase 5 — Loop picker UI and headless list

1. Create `packages/pam/src/ui/loopPickerView.ts`.
2. Render active/recent loops with status, iteration count, and summary.
3. Return watch/inspect/timeline/state actions.
4. Implement text fallback list.
5. Add tests for width safety and action returns.

## Phase 6 — Command routing and help

1. Add `handleLoop(...)` to `packages/pam/src/registerUi.ts`.
2. Route `/pam loop`, `/pam loop list`, `/pam loop watch ...` through `dispatchPam(...)`.
3. Refresh completion cache after loop-relevant run starts where appropriate.
4. Add command metadata to `commandMetadata.ts`.
5. Add help tests if existing command-help tests cover metadata.

## Phase 7 — Autocomplete

1. Extend completion cache or compute loop summaries from durable index.
2. Add completions:
   - `/pam loop` -> `watch`, `list`.
   - `/pam loop watch` -> active/recent loop ProgramRuns.
3. Include descriptions with status/iteration/summary.
4. Test in `completions.test.ts`.

## Phase 8 — Dashboard Active Work panel

1. Extend `DashboardData` with active work rows.
2. Add `activeWork` section to dashboard.
3. Add row action kind for loop watcher.
4. Route selected loop rows to `openPamLoopWatcher(...)`.
5. Preserve existing dashboard behavior and tests.
6. Add tests for Active Work rendering and action routing.

## Phase 9 — Monitor compatibility

1. Leave `/pam monitor` generic.
2. Optional MVP+ only: add non-invasive hint/action to projection if a ProgramRun is a `pamLoop`.
3. Add regression test if touched.

## Phase 10 — Final validation

Minimum recommended validation for implementation:

```bash
cd packages/pam
bun test test/loop-watch-model.test.ts
bun test test/loop-watcher-ui.test.ts
bun test test/completions.test.ts
bun test test/dashboard-manual-ui.test.ts
bun test test/program-monitor.test.ts
cd ../..
bun run typecheck:pam
```

For a larger handoff, run:

```bash
bun run test:pam
bun run test:local-gate
```

Pilotty smoke is optional and should be used only if manual terminal behavior cannot be proven by component tests.

## Implementation agent checklist

- [ ] Durable metadata is additive and backward-compatible.
- [ ] Watcher never treats TUI state as source of truth.
- [ ] Transcript reads are bounded.
- [ ] Missing session file has a clear fallback.
- [ ] Multiple sessions per iteration render deterministically.
- [ ] Completed loops open historically.
- [ ] `/pam monitor` remains generic.
- [ ] Dashboard Active Work routes loop rows to watcher.
- [ ] Autocomplete prioritizes active/recent loops.
- [ ] Tests cover model, UI, completions, dashboard, and monitor compatibility.
