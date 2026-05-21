# RFC: PAM loop live view and active-loop discovery

Status: **implementation-ready design / no code changes in this session**  
Slug: `pam-loop-live-view`  
Directory: `docs/plans/pam-loop-live-view/`

## Executive summary

PAM should add a dedicated transcript-first loop experience for `pamLoop(...)` ProgramRuns:

```text
/pam loop                         # active/recent loop picker
/pam loop list                    # headless/text fallback
/pam loop watch programRun:<id>   # direct transcript-first watcher
```

The loop watcher should default to the live streaming output of the current iteration's associated Pi agent session. As a new loop iteration starts, the watcher should follow the newly associated iteration/session unless the user has explicitly pinned or scrolled away. A secondary toggle should show durable loop state: iteration records, checkpoints, observations, work items/frontier, budgets, artifact refs, and child/session refs.

`/pam dashboard` should grow an **Active Work** panel that lists active/recent Programs, `pamLoop` ProgramRuns, invocations, and agent sessions. Selecting a loop should route to the same watcher. `/pam monitor` remains the generic object/projection monitor; it may later show a hint or action for `pamLoop` ProgramRuns, but it should not silently become the loop watcher.

## Repository/root checks

- Repository root was verified from the working directory as `/Users/oneopane/Documents/code/pi-extensions`.
- `docs/plans/` exists.
- `docs/plans/pam-loop-live-view/` already existed and matched this topic; its exploratory notes are superseded by this RFC package.

## Document map

- [`01-context-and-existing-system.md`](./01-context-and-existing-system.md) — current PAM/Pi architecture, constraints, and confirmed evidence.
- [`02-proposed-architecture.md`](./02-proposed-architecture.md) — watcher UX, data model, event/session mapping, commands, alternatives, tradeoffs.
- [`03-file-level-change-plan.md`](./03-file-level-change-plan.md) — package/file inventory and expected changes.
- [`04-implementation-plan.md`](./04-implementation-plan.md) — atomic, dependency-aware steps for coding agents.
- [`05-testing-rollout-and-risks.md`](./05-testing-rollout-and-risks.md) — tests, rollout, migration, observability, rollback, risks.
- [`evidence.md`](./evidence.md) — exact path/symbol evidence for key claims.
- [`open-questions.md`](./open-questions.md) — blocking and non-blocking unresolved questions.
- [`decision-log.md`](./decision-log.md) — confirmed decisions and rejected alternatives.

## High-level recommendation

1. Build a new PAM loop watcher UI rather than extending `/pam monitor`.
2. Treat durable ProgramRun/NodeRun/events/checkpoints/observations/session bindings as source of truth.
3. Read transcript content from bound Pi session refs (`AgentSessionBindingProjection.sessionFile` / future Pi session API), not from a new PAM transcript store.
4. Add minimal runtime metadata so child call/spawn sessions can be grouped under the loop iteration that caused them.
5. Reuse existing PAM custom TUI patterns from dashboard/manual views and existing slash-command completion plumbing.

## Acceptance criteria summary

- `/pam loop` opens an active/recent loop picker when UI is available and a useful text list otherwise.
- `/pam loop list` prints active/recent loops headlessly.
- `/pam loop watch programRun:<id>` opens a width-safe custom watcher.
- Watcher lists loop iterations in order and follows the newest active iteration/session.
- Current transcript pane shows the selected session stream/tail or a clear fallback if transcript data is unavailable.
- `S` toggles durable loop state/projection view.
- Multiple sessions per iteration are grouped under one iteration with a deterministic ordering.
- Completed loops open in historical/read-only mode.
- `/pam loop watch <tab>` completes active/recent `pamLoop` ProgramRuns first.
- `/pam dashboard` Active Work rows route loops to watcher and other object types to inspector/timeline/session actions.
- `/pam monitor` semantics remain generic.
