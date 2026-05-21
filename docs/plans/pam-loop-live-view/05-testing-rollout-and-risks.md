# 05 — Testing, rollout, and risks

## Testing strategy

Follow `TESTING.md`: cheapest deterministic proof first, package-local iteration before root-wide validation, no real model by default.

### Unit/model tests

New `loopWatchModel` tests should use synthetic durable events and `buildDurableExecutionIndex(...)`:

- Detect `pamLoop` ProgramRuns from `pam.loop.iteration_completed` payload `loopKind: "pamLoop"`.
- Build iteration rows from started/completed events.
- Include `itemId`, `itemSummary`, `status`, `done`, `summary`, `error`, state snapshots.
- Group sessions by explicit metadata.
- Group sessions by `parentNodeRunId` child/descendant edges.
- Mark timestamp grouping as fallback.
- Keep unmatched sessions visible.
- Support completed/historical loops.

### Runtime compatibility tests

Add/extend flow tests to prove metadata is additive:

- Existing flow loop tests still pass.
- Old durable events with no loop metadata still project.
- Child call/spawn NodeRuns inside a loop get parentage after the implementation.
- Session binding metadata does not break `AgentSessionBindingProjection`.

### UI component tests

Follow `packages/pam/test/dashboard-manual-ui.test.ts` style:

- Width-safe render at narrow and wide widths.
- Live polling toggles and dispose clears timers.
- Refresh does not overlap.
- State toggle changes rendered content.
- Follow toggle selects a new iteration when model refresh adds one.
- Multiple sessions can be cycled.
- Missing transcript/session file renders a warning/fallback.
- Action shortcuts return safe action kinds.

### Command and completion tests

- `/pam loop` routes to picker/list fallback.
- `/pam loop list` returns active/recent rows headlessly.
- `/pam loop watch programRun:<id>` resolves refs and bare ids.
- `/pam loop watch <tab>` returns loop ProgramRuns before generic refs.
- Command metadata/help includes `loop`, `loop watch`, and `loop list`.

### Dashboard tests

Extend dashboard tests to cover:

- Active Work section renders.
- Loop row action returns `watch-loop` or opens watcher wrapper.
- Existing dashboard shortcuts still work.
- Manual/back lifecycle remains unchanged.

### Suggested validation commands

Targeted iteration:

```bash
cd packages/pam
bun test test/loop-watch-model.test.ts
bun test test/loop-watcher-ui.test.ts
bun test test/completions.test.ts
bun test test/dashboard-manual-ui.test.ts
bun test test/program-monitor.test.ts
```

Package validation:

```bash
bun run typecheck:pam
bun run test:pam
```

Large handoff validation:

```bash
bun run test:local-gate
```

Pilotty/manual smokes are optional and should use temp/ignored log directories.

## Rollout plan

1. Land durable metadata/model behind no user-visible command changes.
2. Land loop watch model and tests.
3. Land watcher UI and direct `/pam loop watch` command.
4. Land `/pam loop` picker and `/pam loop list` fallback.
5. Land autocomplete.
6. Land dashboard Active Work integration.
7. Optionally add `/pam monitor` hint/action in a follow-up.

This sequence allows review and rollback by layer.

## Migration and compatibility

- No storage migration should be required.
- New durable event fields are additive.
- Old ProgramRuns without session grouping metadata still open with best-effort grouping/fallback.
- Existing `/pam monitor` behavior remains compatible.
- Existing `pamLoop(...)` API and result shape remain compatible.

## Observability

The implementation should surface, at minimum:

- Loop watcher refresh errors in the UI footer/detail pane.
- Session transcript read/parse errors as warnings in the transcript pane.
- Grouping mode per session in debug/detail view (`explicit`, `node-child`, `timestamp-fallback`, etc.).
- Counts for unmatched sessions and missing session files.

Avoid writing extra `.pi` debug artifacts unless explicitly opted in.

## Rollback/fallbacks

- If watcher UI fails, fall back to text rows and direct inspect/timeline commands.
- If transcript tailing fails, show durable iteration status and session metadata.
- If metadata grouping is unavailable, use timestamp fallback and label it as best-effort.
- If dashboard Active Work creates regressions, it can be disabled while direct `/pam loop watch` remains useful.

## Key risks

1. **Transcript stream API uncertainty** — Current confirmed path is session file parsing/tailing. True push streaming may not be available.
2. **Weak current iteration/session correlation** — Needs minimal durable parentage/metadata improvement.
3. **Multiple sessions per iteration** — Must be explicit and deterministic to avoid hiding work.
4. **Large transcripts** — Must use bounded tails, truncation, and scrollback limits.
5. **Nested loops/composite agents** — May create nested ProgramRuns or multiple child sessions; MVP should show refs and avoid over-flattening.
6. **UI complexity** — Watcher should reuse dashboard modal patterns for refresh/dispose and keep keybindings simple.
7. **Durable compatibility** — Add fields only; do not rename event types or projection fields.

## Acceptance criteria

- Commands `/pam loop`, `/pam loop list`, and `/pam loop watch programRun:<id>` exist and behave as specified.
- Watcher is transcript-first and follows new iterations by default.
- State view is secondary and toggleable.
- Dashboard Active Work routes loop rows to watcher.
- Autocomplete prioritizes active/recent loops.
- Completed loops open historically.
- Missing transcript/session data degrades gracefully.
- Existing generic monitor remains generic.
- Deterministic tests cover runtime metadata, model, UI, completions, dashboard routing, and monitor compatibility.
