# 02 — Proposed architecture

## Product model

The UX has two complementary surfaces:

1. **Transcript-first loop watcher** — focused on the current iteration's agent/session output.
2. **State/projection view** — toggleable durable state view for checkpoints, observations, work items/frontier, budgets, artifacts, and child refs.

The watcher is not the source of truth. It rebuilds semantic state from durable ProgramRun/NodeRun/event projections and reads transcript text from bound Pi session refs.

## Command ergonomics

```text
/pam loop                         # active/recent loop picker
/pam loop list                    # headless/text fallback
/pam loop watch programRun:<id>   # direct watcher
```

Recommended later optional aliases:

```text
/pam:loop                         # direct alias, if useful
/pam loop watch <id>              # accepts bare ProgramRun id
/pam monitor programRun:<id> --live-loop  # opt-in, not MVP default
```

`/pam loop watch <tab>` should prioritize active/recent `pamLoop` ProgramRuns with descriptions like:

```text
programRun:pr_123  running · 3/10 · implement feature X
programRun:pr_456  paused · 1/5 · docs cleanup
```

## UI flows

### `/pam loop` picker

When custom UI exists, open an overlay picker:

```text
Active PAM Loops
────────────────────────────────────────────────────────────
› programRun:pr_123  running   3/10  implement feature X
  programRun:pr_456  paused    1/5   docs cleanup
  programRun:pr_789  failed    2/4   test migration

Enter watch • S state • T timeline • I inspect • / search • q close
```

When custom UI is unavailable, print the same rows as text and include the direct watch command.

### `/pam loop watch programRun:<id>` watcher

Default transcript mode:

```text
PAM Loop pr_123 · running · iteration 3/10 · follow on
────────────────────────────────────────────────────────────
Iterations
✓ 0 draft      session-binding-a  implementer
✓ 1 review     session-binding-b  reviewer
› 2 repair     session-binding-c  implementer  running

Transcript · iteration 2 · agent implementer · /tmp/session.jsonl
[streaming/tailing transcript excerpt]

S state • T timeline • J/K iteration • Tab session • O inspect • R refresh • F follow • q close
```

State mode (`S`):

```text
Loop State · pr_123
────────────────────────────────────────────────────────────
status: running
iterations: 3/10
current item: repair
checkpoints: cp_1, cp_2
observations: obs_7
budget: calls 3/10, loopIterations 3/10

latest state snapshot / checkpoint summary / observation summaries
```

### Dashboard Active Work panel

`/pam dashboard` should add an **Active Work** section before or near Runs:

- Active/recent Programs and ProgramRuns.
- `pamLoop` ProgramRuns highlighted as loops.
- Invocations and agent sessions with resumable/open-session affordances.

Routing:

- `pamLoop` ProgramRun row + Enter: open loop watcher.
- Generic ProgramRun row: inspector.
- Invocation row: inspector, session action when available.
- AgentSessionBinding row: session path action / inspector.
- Timeline/topology/lineage shortcuts continue to use existing routes.

## Data model

Create a loop-specific view model service in PAM UI/services code. Suggested shape:

```ts
interface LoopWatchModel {
  programRunId: string;
  programId?: string;
  status: string;
  startedAt?: string;
  updatedAt?: string;
  completedAt?: string;
  maxIterations?: number;
  currentIteration?: number;
  iterations: LoopWatchIteration[];
  checkpoints: CheckpointProjection[];
  observations: ObservationEnvelopeProjection[];
  sessions: AgentSessionBindingProjection[];
  missingSessionReason?: string;
}

interface LoopWatchIteration {
  iteration: number;
  nodeId?: string;
  iterationNodeRunId?: string;
  status?: string;
  itemId?: string;
  itemSummary?: string;
  done?: boolean;
  summary?: string;
  error?: string;
  state?: unknown;
  checkpointIds: string[];
  observationIds: string[];
  sessions: LoopWatchSession[];
}

interface LoopWatchSession {
  bindingId: string;
  agentId?: string;
  invocationId?: string;
  runId?: string;
  taskId?: string;
  sessionId?: string;
  sessionFile?: string;
  selectedAt: string;
  role: "primary" | "secondary";
  grouping: "explicit" | "node-child" | "metadata" | "timestamp-fallback" | "unmatched";
}
```

## Iteration-to-session mapping

Preferred deterministic mapping order:

1. **Explicit loop metadata** on `AgentSessionBindingProjection.metadata`, e.g. `{ loopKind: "pamLoop", iteration, iterationNodeRunId }`.
2. **Node parentage**: session binding's `nodeRunId` belongs to a child `NodeRunProjection` whose `parentNodeRunId` is the iteration `nodeRunId` or is in its descendant subtree.
3. **Direct node match**: binding `nodeRunId` equals the iteration `nodeRunId` (unlikely for child calls, but safe).
4. **Timestamp fallback**: binding `selectedAt` falls between iteration started and next iteration started/completion. This must be labeled as best-effort.
5. **Unmatched sessions**: shown in a separate section, not silently assigned.

### Minimal runtime metadata improvement

Implement one of these small, durable improvements before relying on grouping in the watcher:

- Add an execution-scope stack/current node context in `FlowRuntimeImpl.withProgramTerminalSuppressed(...)` or loop body execution so child `call`/`spawn` NodeRuns receive `parentNodeRunId: iteration.nodeRunId`.
- Also add binding metadata in `recordAgentSession(...)` / `spawnNow(...)` when the current scope is a `pamLoop` iteration: `{ loopKind: "pamLoop", iteration, iterationNodeRunId }`.

The parentage edge is generally useful beyond the watcher; binding metadata makes loop grouping robust and easy to query.

## Transcript data source

Confirmed facts:

- PAM stores Pi session refs, not a private transcript store.
- `AgentSessionBindingProjection.sessionFile` is populated from `sessionPath`/`sessionFile` by the durable projector.
- `packages/pam/src/services/sessions.ts` has `tailJsonlFile(...)` and `parseSessionService(...)`; `packages/pam/src/sessionParser.ts` parses Pi session JSONL into entries/active branch/rollups.

MVP transcript source:

1. If `sessionFile` exists, read/tail the JSONL file.
2. Render a bounded transcript tail from the active branch or recent entries.
3. Poll file size/mtime or poll durable model refresh; true push streaming can be a later optimization if Pi exposes a stable session stream API.
4. If no file exists, show session id/metadata plus durable iteration summary and explain what is missing.

Do not introduce a PAM transcript store.

## Multiple sessions per iteration

One iteration may call/spawn multiple agents. Render all sessions under the iteration:

- Default focused session: active/running/interactable session if known; otherwise first by `selectedAt`.
- Alternate sessions: compact tabs or rows (`Tab` cycles).
- Stacked transcript cards are acceptable in historical mode, but live mode should keep one focused transcript to preserve readability.

## Completed/historical behavior

Completed loops open in historical mode:

- No auto-follow unless user enables it and new events appear.
- Transcript panes show bounded tails and parser summaries.
- State toggle remains fully available from durable projections.
- Missing transcript data is a warning, not an error.

## Live refresh/follow semantics

- Poll durable events/projections on a configurable interval, following dashboard's refresh/de-overlap pattern.
- Poll/tail selected session file more frequently while live/follow is enabled.
- If the user scrolls transcript or pins an older iteration, disable auto-follow until `F` is pressed.
- When a new iteration starts and follow is enabled, select that iteration and first available session. If the session binding arrives after the iteration event, show "waiting for session binding" and continue polling.

## Shared schema/form UI

Shared/schema form UI may be used only for bounded structured state display in the secondary state panel. It must not become the primary transcript renderer and must not move PAM-specific orchestration into `shared`.

## Alternatives and tradeoffs

### Chosen: dedicated watcher

Pros: aligns with transcript-first goal, avoids surprising `/pam monitor` users, can have loop-specific keybindings.  
Cons: new UI surface and service model.

### Rejected as primary: overload `/pam monitor`

`/pam monitor` currently opens generic object inspection. Overloading it would blur projection monitoring and live loop transcript UX.

### Rejected as primary: dashboard-embedded transcript

Dashboard is broad and discovery-oriented. Embedding full transcripts would dominate the dashboard and complicate focus/keybindings.

### Rejected as primary: projection-first MVP

Easier to build, but it fails the core goal: watching each iteration's agent/session output live.
