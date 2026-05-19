# PAM Agent-Call Tool Box Lifecycle Research

Scope: compare PAM's `pam_call_agent`/agent-dispatch tool UX with the two reference Pi subagent extensions cloned at `/tmp/pi-minimal-subagent` and `/tmp/pi-subagents`.

Implementation follow-up: the first-pass foreground live-update plan described here has been implemented in this branch for `pam_call_agent`. Historical statements below that say PAM "currently" did not use `onUpdate` describe the pre-change baseline captured during research.

## Executive summary

Pi already supports live tool-row updates through the tool `execute(..., onUpdate, ctx)` callback. When a tool calls `onUpdate(partialToolResult)`, Pi emits `tool_execution_update`; the interactive TUI updates the existing `ToolExecutionComponent` with `isPartial=true` and re-runs the tool's `renderResult` for the same row.

The reference subagent extensions use that path heavily for foreground child-agent runs. They parse child Pi JSON events, maintain a compact progress model, and repeatedly call `onUpdate` with a normal `AgentToolResult` shape whose `details` contain the current child-agent state.

PAM currently does not use `onUpdate` for core PAM tools. `pam_call_agent` blocks until `callAgentService()` completes, then returns one final result. PAM's SDK dispatch does subscribe to child Pi session events, but those events are accumulated in memory and exposed only in final `details.activities`; they are not forwarded to the outer tool row while the call is running.

Net UX difference:

- Reference foreground subagent rows visibly evolve: queued/running, current tool, recent tool/result activity, final output, error/paused/detached states.
- PAM foreground `pam_call_agent` rows show the call shell while executing and only become semantically useful at tool end.
- PAM background tools (`pam_spawn_agent` + `pam_agent_status`/`pam_await_agent`) expose durable handles and polling/status follow-up, but no persistent live widget comparable to `pi-subagents` async widgets.

## Pi core tool-row lifecycle

Relevant Pi files inspected:

- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-agent-core/dist/agent-loop.js`
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/tools/tool-definition-wrapper.js`
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/tool-execution.js`
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/interactive-mode.js`

Lifecycle:

1. The agent loop emits `tool_execution_start` before running a tool.
2. Pi calls the registered tool as `execute(toolCallId, params, signal, onUpdate, ctx)`.
3. If the tool calls `onUpdate(partialResult)`, the agent loop emits `tool_execution_update` with `partialResult`.
4. Interactive mode handles that event by calling `ToolExecutionComponent.updateResult({ ...partialResult, isError: false }, true)`.
5. `ToolExecutionComponent` re-renders the row:
   - `renderCall(args, theme, context)` is called first.
   - If there is a result or partial result, `renderResult(result, { expanded, isPartial }, theme, context)` is called.
   - Pending rows use the pending background; final rows use success/error backgrounds.
6. At completion, Pi emits `tool_execution_end`; interactive mode calls `updateResult(finalResult, false)` and removes the row from its pending map.

The render context includes useful state for richer tool UIs:

- `executionStarted`
- `argsComplete`
- `isPartial`
- `expanded`
- `isError`
- `toolCallId`
- `state` for renderer-owned local timers/cache
- `invalidate()` to request rerender from a renderer component

Important implication: a PAM tool can stream progress without changing Pi core if its `execute` implementation accepts and calls `onUpdate`.

## Minimal subagent extension behavior

Reference files:

- `/tmp/pi-minimal-subagent/src/index.ts`
- `/tmp/pi-minimal-subagent/src/runner.ts`
- `/tmp/pi-minimal-subagent/src/runner-events.js`
- `/tmp/pi-minimal-subagent/src/render.ts`

### Functionality

The minimal extension registers one `subagent` tool with parameters `{ agent, task }`. It intentionally avoids orchestration features: parallelism is achieved by the parent issuing multiple tool calls in one turn.

`runner.ts` spawns a child Pi process in JSON mode, records stdout/stderr artifacts, parses JSONL events, and supports abort/kill behavior. Its `emitUpdate()` sends:

```ts
onUpdate?.({
  content: [{ type: "text", text: getSubagentProgressText(result) }],
  details: makeDetails([result]),
});
```

While running, `result.exitCode` is `-1`, which the renderer treats as `running`.

### Parsed child events

`runner-events.js` converts child Pi events into a compact progress model:

- `message_update` thinking events update a running/completed thinking activity.
- `tool_execution_start` creates/updates a running tool execution with an args preview.
- `tool_execution_update` records partial tool result text.
- `tool_execution_end` marks the tool completed/error and stores latest result text.
- `message_end`, `turn_end`, and `agent_end` collect assistant messages and usage.

It caps retained activity to avoid unbounded details:

- 25 stored tool executions.
- 50 stored activities.
- stdout tail capped separately.

### UI/UX

`render.ts` provides `renderSubagentCall` and `renderSubagentResult`.

Collapsed view shows:

- Status icon: running `…`, completed `✓`, failed `×`.
- Agent name.
- Recent activity lines, including tool/thinking activity.
- A small final-output or error preview.
- Usage/model summary.
- `keyHint("app.tools.expand", "to expand")` rather than hard-coded keys.

Expanded view shows:

- Agent metadata.
- Full task.
- Activity section.
- Markdown final output.
- Error section.
- Usage/model summary.

This is a simple, high-signal pattern for PAM to emulate first.

## Full `pi-subagents` extension behavior

Reference files:

- `/tmp/pi-subagents/src/extension/index.ts`
- `/tmp/pi-subagents/src/runs/foreground/execution.ts`
- `/tmp/pi-subagents/src/runs/foreground/chain-execution.ts`
- `/tmp/pi-subagents/src/runs/foreground/subagent-executor.ts`
- `/tmp/pi-subagents/src/runs/background/async-execution.ts`
- `/tmp/pi-subagents/src/runs/background/subagent-runner.ts`
- `/tmp/pi-subagents/src/runs/background/async-job-tracker.ts`
- `/tmp/pi-subagents/src/runs/background/result-watcher.ts`
- `/tmp/pi-subagents/src/tui/render.ts`

### Foreground behavior

The foreground execution path spawns child Pi and parses child JSON events. It maintains both a result and a progress snapshot. On significant changes it calls `onUpdate` with:

```ts
{
  content: [{ type: "text", text }],
  details: {
    mode: "single" | "parallel" | "chain",
    results: [...],
    progress: [...],
    controlEvents,
  }
}
```

Progress contains fields such as:

- `status`
- `agent`
- `index`
- `toolCount`
- `turnCount`
- `tokens`
- `durationMs`
- `currentTool`
- `currentToolArgs`
- `currentToolStartedAt`
- `currentPath`
- `recentTools`
- `recentOutput`
- `lastActivityAt`
- `activityState`

For chains and parallel runs, wrapper code merges the active step's partial update into aggregate `details.results`/`details.progress` so the same outer tool row shows multi-agent progress.

### Foreground UI

The main renderer:

- Shows animated spinner frames for running rows.
- Shows current tool and elapsed time.
- Shows live status/attention text.
- Shows recent tools and recent output in expanded mode.
- Shows `Press Ctrl+O for live detail` when collapsed.
- Shows output/artifact/session paths.
- Handles single, parallel, and chain layouts.
- Truncates and width-fits output carefully.

`syncResultAnimation(result, context)` starts a timer that calls `context.invalidate()` while a result is running, so spinner frames update even between `onUpdate` calls.

### Background behavior

Async mode returns immediately with a started message and details containing `asyncId`/`asyncDir`. A separate runner process writes:

- `status.json`
- `events.jsonl`
- output logs
- final result JSON

The extension then uses three UI channels outside the original tool row:

1. **Async job tracker** polls status files and updates an in-memory job map.
2. **Widget** uses `ctx.ui.setWidget(...)` and `ctx.ui.requestRender?.()` to render live background jobs above/below the editor.
3. **Completion notification** watches final result files and sends a custom `subagent-notify` message when a background job completes.

This is significantly richer than a single tool row. It is useful for long-running detached PAM invocations, but is a larger feature than foreground `pam_call_agent` progress.

## PAM current behavior

Relevant PAM files:

- `packages/pam/src/registerCoreTools.ts`
- `packages/pam/src/services/dispatch.ts`
- `packages/pam/src/core/runtime/invocationRunner.ts`
- `packages/pam/src/core/runtime/sdkSessionWorkerBackend.ts`
- `packages/pam/src/core/runtime/modelExecutor.ts`
- `packages/pam/src/sdkDispatch.ts`
- `packages/pam/src/core/executor/queueOwner.ts`
- `packages/pam/src/core/runtime/backgroundInvocationRunner.ts`
- `packages/pam/src/ui/renderers.ts`
- `packages/shared/src/toolbox/renderer.ts`
- `packages/shared/src/toolbox/status.ts`

### `pam_call_agent`

`registerCoreTools.ts` registers `pam_call_agent` with:

```ts
async execute(_toolCallId, params) {
  const result = await callAgentService(serviceContext(store()), params as any);
  return { content: [{ type: "text", text: conciseAgentResponse(result) }], details: result };
}
```

The execute function currently ignores `signal`, `onUpdate`, and `ctx`.

`callAgentService()` runs `new InvocationRunner(ctx.store).run(...)`. For immediate calls this is blocking:

1. `prepareInvocation()` creates task/run/invocation records and a manifest.
2. `executePreparedInvocation()` runs either composite execution or SDK session execution.
3. `finalizePreparedInvocation()` finalizes durable records and returns `PamCallAgentResult`.
4. `writeRunAgentReport()` writes the run-agent report after the call completes.
5. `pam.call_agent.completed` is recorded after the call completes.

During this blocking period, the outer Pi tool row has only core lifecycle state (`tool_execution_start`) and the call renderer. It receives no `partialResult`.

### PAM SDK event capture

`dispatchTaskWithSdk()` does subscribe to Pi SDK session events:

```ts
const unsubscribe = session.subscribe((event: any) => {
  events.push(event);
  if (event?.type === "message_update" && event?.assistantMessageEvent?.type === "text_delta") {
    text += String(event.assistantMessageEvent.delta ?? "");
  }
});
```

But this is an internal accumulation only. At the end, it returns:

- `stdout`
- `finalResponse`
- `usage`
- `activities: events.map(normalizeSdkEvent).filter(Boolean)`
- `structuredOutput`

`runModelExecutor()` then records semantic events after completion. Therefore PAM has enough raw event information to build progress, but no callback path carries it to the parent tool row live.

### PAM renderers

PAM uses the shared tool-box renderer:

- PAM domain profiles live in `packages/pam/src/ui/renderers.ts`.
- Generic rendering behavior lives in `packages/shared/src/toolbox/renderer.ts`.

The shared renderer already understands `options.isPartial`:

- `normalizeToolBoxStatus(..., isPartial)` returns `running`.
- Result rows render with pending background while partial.

However, current PAM profile summary has this early return:

```ts
if (isPartial) return "tool running…";
```

And the shared renderer suppresses expanded sections for partial rows:

```ts
if (mode !== "compact" && !options.isPartial && (options.expanded || forceExpanded)) {
  // render sections
}
```

So even if PAM starts sending partial results, the first visible result would initially be generic (`… PAM running · tool running…`) unless the PAM summary and/or shared partial-section rules are adjusted.

### `pam_spawn_agent` and background tools

PAM background flow is durable but not widget-oriented:

- `pam_spawn_agent` prepares an invocation, creates a background record, spawns `backgroundInvocationRunner.ts`, and immediately returns handle IDs.
- The background runner heartbeats durable state, executes the invocation, writes a result JSON, and writes a handoff.
- `pam_agent_status` reconciles/read status and optionally final result.
- `pam_await_agent` polls status until terminal or timeout.
- `pam_interrupt_agent` and `pam_resume_agent` operate against background records.

This is functionally solid but visually follow-up driven. There is no PAM equivalent of `pi-subagents`' live async widget or completion notification message.

## Lifecycle comparison table

| Phase | Pi core capability | Minimal subagent | Full pi-subagents | PAM current |
| --- | --- | --- | --- | --- |
| Tool row created | `tool_execution_start` creates/marks component running | Yes | Yes | Yes |
| Live foreground update | Tool calls `onUpdate(partialResult)` | Yes, on parsed child events | Yes, rich progress snapshots | No |
| Current child tool visible | Renderer reads partial `details` | Yes | Yes, with current path/duration | Only after final in `activities`, not live |
| Recent output visible | Partial `content`/`details` | Yes | Yes | No |
| Chain/parallel aggregation | Tool-defined detail schema | Not built-in | Yes | PAM orchestration returns final aggregate only |
| Running animation | Renderer timer via `invalidate()` possible | Mostly update-driven | Yes | No running-result animation |
| Background start | Tool can return handle immediately | N/A | Yes async mode | Yes `pam_spawn_agent` |
| Background live display | Extension widget/custom messages | N/A | Yes widget + notifications | No widget; status/await tools only |
| Final output | `tool_execution_end` final result | Yes | Yes | Yes |
| Durable refs | Tool details | Artifacts only | session/artifacts/async dirs | Strong run/task/invocation/manifest refs |

## Design options for PAM

### Option A — Foreground `pam_call_agent` live updates only

This is the smallest useful improvement.

Implementation shape:

1. Extend `pam_call_agent` execute to accept `onUpdate`.
2. Add an optional progress callback through:
   - `callAgentService()`
   - `InvocationRunner.runBlocking()` / `executePreparedInvocation()`
   - `runModelExecutor()`
   - `dispatchTaskWithSdk()`
3. Emit a partial result after `prepareInvocation()` so the row can show run/task/invocation/manifest refs immediately.
4. Emit throttled partial results from SDK session events.
5. Keep final result unchanged.

Suggested partial details shape:

```ts
{
  agent,
  status: "running",
  target,
  queuePolicy,
  runId,
  taskId,
  invocationId,
  manifestRef,
  session,
  startedAt,
  updatedAt,
  progress: {
    eventCount,
    turnCount,
    toolCount,
    currentTool,
    currentToolStartedAt,
    lastActivityAt,
    recentTools,
    recentEvents
  },
  activities: recentNormalizedEvents
}
```

Recommended throttling: at most once every 250-500ms, plus immediate updates for:

- prepared/refs available
- tool start
- tool end/error
- final assistant stop/error

Security/privacy note: avoid streaming raw text deltas into partial details. Prefer counts, event types, tool names, and short sanitized previews. Final response is already returned by the tool at completion.

Renderer changes needed:

- Remove or specialize the `if (isPartial) return "tool running…"` early return in `compactProfileSummary()` so partial PAM agent calls can show `agent`, `run`, `invocation`, and latest progress.
- Consider allowing sections for partial expanded mode, or add a specific partial summary that is rich enough collapsed.
- Add optional animation if we want spinner movement between updates; not required for first pass.

### Option B — PAM background widget for `pam_spawn_agent`

This mirrors `pi-subagents` async UX but is a larger feature.

Implementation shape:

- Track started background invocations in extension process state.
- Poll/reconcile records on an interval while any are non-terminal.
- Render a widget via `ctx.ui.setWidget()` with:
  - background ID
  - agent
  - run/task/invocation refs
  - queued/running/succeeded/failed status
  - heartbeat age
  - result availability
  - suggested commands (`pam_agent_status`, `pam_await_agent`, `pam_interrupt_agent`)
- Send custom notification messages when background invocations complete.

This should be considered after Option A because it introduces persistent UI state, polling, cleanup, and multi-session/stale-context concerns.

### Option C — Full child-event progress model

This is closest to `pi-subagents` foreground UX.

Implementation shape:

- Define a first-class PAM `AgentProgress` detail type.
- Normalize SDK events into:
  - current tool
  - recent tools
  - recent output summary
  - token/usage counts
  - attention/activity state
- Render dedicated `Agent call` progress sections while partial.

This offers the best UX but requires more schema/API design.

## Recommended path

Start with Option A.

Reasoning:

- It uses Pi's existing `onUpdate` lifecycle.
- PAM already captures SDK events; it needs a callback path, not a new subprocess parser.
- It improves the most painful foreground UX gap without designing a background widget system.
- It keeps final result shape stable for existing callers/tests.

Suggested first milestone:

1. Add progress callbacks and emit partials at `prepareInvocation()` and from SDK event subscription.
2. Keep partial content conservative: `PAM agent <agent> running: run=<runId> invocation=<invocationId> latest=<event/tool>`.
3. Update PAM renderer summary for partial details.
4. Add tests that `pamToolResultRenderer(..., { isPartial: true })` shows `running`, agent, run/invocation, and latest progress instead of only `tool running…`.
5. Do not add widgets yet.

## Concrete implementation notes

### Tool registration signature

`registerPamTool()` already forwards all execute arguments to the tool implementation. A PAM tool can declare:

```ts
async execute(_toolCallId, params, signal, onUpdate, ctx) { ... }
```

No Pi registration change should be needed for the tool to receive `onUpdate`.

### Callback propagation

Potential type:

```ts
export interface PamInvocationProgressEvent {
  phase: "prepared" | "started" | "sdk-event" | "completed" | "failed";
  runId?: string;
  taskId?: string;
  invocationId?: string;
  agent?: string;
  status?: string;
  manifestRef?: unknown;
  session?: unknown;
  event?: unknown;
  activities?: unknown[];
  updatedAt: string;
}
```

Then service/tool code can convert that to an `AgentToolResult` partial.

### SDK dispatch hook

`dispatchTaskWithSdk()` is the best source for live SDK events. Add an optional callback such as:

```ts
onEvent?: (event: { raw: unknown; normalized?: Json; textLength: number; eventCount: number }) => void
```

Call it from `session.subscribe()` after normalizing the event. Do not call `onUpdate` directly from low-level SDK code; keep Pi tool-result shaping near the service/tool layer.

### Renderer impact

Current shared renderer suppresses expanded sections while partial. For a minimal first pass, make `compactProfileSummary()` useful for partial agent calls. For a richer pass, add a shared/profile flag such as `renderPartialSections` or `partialSections`.

### Tests

Useful unit tests:

- Partial PAM agent result renders `running` and includes agent/ref/progress summary.
- Final PAM agent result still renders response/refs/activity as before.
- Activity filtering still hides stream deltas by default.
- `pam_call_agent` execute calls `onUpdate` at least once in fake SDK mode.
- Throttling prevents excessive updates for many text deltas.

## UX copy recommendations

For foreground partial row, prefer compact, stable text:

```text
… PAM running · agent=validator · status=running · run=run-... · invocation=invocation-... · progress=tool_execution_start · tool=read
```

Expanded partial row should eventually show:

```text
Agent call:
  agent: validator
  status: running
  target: new
  progress: tool_execution_start · tool=read
Refs:
  run: ...
  task: ...
  invocation: ...
  manifest: manifest:...
Activity:
  events: 12 total
  tool: 3
  lifecycle: 2
Inspect:
  pam_run_show runId=...
  /pam inspect invocation:...
```

For background rows/status, keep the command-oriented PAM style:

```text
PAM background invocation bg-... is running
run=... · invocation=... · heartbeat=2s ago
next: pam_agent_status backgroundId=... · pam_await_agent backgroundId=... · pam_interrupt_agent backgroundId=... mode=soft
```
