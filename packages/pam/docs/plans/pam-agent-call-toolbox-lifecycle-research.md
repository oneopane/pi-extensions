# PAM Agent-Call Tool Box Lifecycle Research

Scope: compare PAM's `pam_call_agent`/agent-dispatch tool UX with the two reference Pi subagent extensions cloned at `/tmp/pi-minimal-subagent` and `/tmp/pi-subagents`.

Implementation follow-up: the first-pass foreground live-update plan described here has been implemented in this branch for `pam_call_agent`. Historical baseline sections are retained for context and explicitly marked as pre-change behavior.

## Executive summary

Pi already supports live tool-row updates through the tool `execute(..., onUpdate, ctx)` callback. When a tool calls `onUpdate(partialToolResult)`, Pi emits `tool_execution_update`; the interactive TUI updates the existing `ToolExecutionComponent` with `isPartial=true` and re-runs the tool's `renderResult` for the same row.

The reference subagent extensions use that path heavily for foreground child-agent runs. They parse child Pi JSON events, maintain a compact progress model, and repeatedly call `onUpdate` with a normal `AgentToolResult` shape whose `details` contain the current child-agent state.

The pre-change PAM gap was that `pam_call_agent` blocked until `callAgentService()` completed, then returned one final result. PAM's SDK dispatch subscribed to child Pi session events, but only exposed them after completion in final `details.activities`.

This branch implements the first-pass foreground fix for `pam_call_agent`:

- `pam_call_agent.execute(...)` now accepts Pi's `onUpdate` callback.
- Progress callbacks are threaded through `callAgentService()`, `InvocationRunner`, `SdkSessionWorkerBackend`, `runModelExecutor()`, and `dispatchTaskWithSdk()`.
- `InvocationRunner.runBlocking()` emits an initial `prepared` update after durable refs and the invocation manifest exist.
- `dispatchTaskWithSdk()` emits normalized child SDK session events as progress updates while the child call runs.
- `registerCoreTools.ts` converts those progress events into partial tool results containing `agent`, `status`, `target`, `queuePolicy`, `runId`, `taskId`, `invocationId`, `manifestRef`, `session`, compact `progress`, and bounded recent `activities`.
- `packages/pam/src/ui/renderers.ts` now renders partial PAM agent-call summaries with live refs/progress instead of the generic `tool running…` fallback.

Net UX after this pass:

- Foreground `pam_call_agent` rows now visibly evolve from prepared/running refs to latest SDK/tool progress and then final output.
- Final `pam_call_agent` result shape remains unchanged for callers.
- PAM background tools (`pam_spawn_agent` + `pam_agent_status`/`pam_await_agent`) still expose durable handles and polling/status follow-up, but no persistent live widget comparable to `pi-subagents` async widgets yet.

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

## PAM baseline and implemented behavior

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

### Pre-change `pam_call_agent` baseline

`registerCoreTools.ts` registers `pam_call_agent` with:

```ts
async execute(_toolCallId, params) {
  const result = await callAgentService(serviceContext(store()), params as any);
  return { content: [{ type: "text", text: conciseAgentResponse(result) }], details: result };
}
```

The execute function previously ignored `signal`, `onUpdate`, and `ctx`.

`callAgentService()` runs `new InvocationRunner(ctx.store).run(...)`. For immediate calls this is blocking:

1. `prepareInvocation()` creates task/run/invocation records and a manifest.
2. `executePreparedInvocation()` runs either composite execution or SDK session execution.
3. `finalizePreparedInvocation()` finalizes durable records and returns `PamCallAgentResult`.
4. `writeRunAgentReport()` writes the run-agent report after the call completes.
5. `pam.call_agent.completed` is recorded after the call completes.

During this blocking period, the outer Pi tool row has only core lifecycle state (`tool_execution_start`) and the call renderer. It receives no `partialResult`.

### Pre-change PAM SDK event capture

`dispatchTaskWithSdk()` already subscribed to Pi SDK session events:

```ts
const unsubscribe = session.subscribe((event: any) => {
  events.push(event);
  if (event?.type === "message_update" && event?.assistantMessageEvent?.type === "text_delta") {
    text += String(event.assistantMessageEvent.delta ?? "");
  }
});
```

Before the first-pass implementation, this was an internal accumulation only. At the end, it returned:

- `stdout`
- `finalResponse`
- `usage`
- `activities: events.map(normalizeSdkEvent).filter(Boolean)`
- `structuredOutput`

`runModelExecutor()` then records semantic events after completion. Therefore PAM had enough raw event information to build progress, but no callback path carried it to the parent tool row live.

### PAM renderers

PAM uses the shared tool-box renderer:

- PAM domain profiles live in `packages/pam/src/ui/renderers.ts`.
- Generic rendering behavior lives in `packages/shared/src/toolbox/renderer.ts`.

The shared renderer already understands `options.isPartial`:

- `normalizeToolBoxStatus(..., isPartial)` returns `running`.
- Result rows render with pending background while partial.

Before the first-pass implementation, the PAM profile summary had this early return:

```ts
if (isPartial) return "tool running…";
```

And the shared renderer suppresses expanded sections for partial rows:

```ts
if (mode !== "compact" && !options.isPartial && (options.expanded || forceExpanded)) {
  // render sections
}
```

That summary gap is now fixed for `pam_call_agent` partials by specializing the partial summary path in `compactProfileSummary()`. Shared expanded sections are still suppressed while partial, so this pass intentionally keeps live detail compact rather than changing `packages/shared/src/toolbox/renderer.ts`.

### First-pass `pam_call_agent` implementation

Implemented files:

- `packages/pam/src/core/types/runtime.ts`
  - Added `PamInvocationProgressEvent` as the internal progress event shape.
- `packages/pam/src/sdkDispatch.ts`
  - Added `SdkDispatchProgressEvent` and optional `onEvent` callback.
  - Emits progress from real SDK `session.subscribe(...)` events after normalization.
  - Emits a fake progress event in `PAM_FAKE_SDK_DISPATCH=1` mode so tests exercise the same path.
- `packages/pam/src/core/runtime/modelExecutor.ts`
  - Added `onDispatchEvent` dispatch option and forwards it into SDK dispatch.
- `packages/pam/src/core/runtime/sdkSessionWorkerBackend.ts`
  - Accepts `onDispatchEvent` and passes it to `runModelExecutor()`.
- `packages/pam/src/core/runtime/invocationRunner.ts`
  - Adds `onProgress` to invocation requests.
  - Emits a `prepared` progress event after task/run/invocation/manifest refs exist.
  - Converts SDK dispatch progress into invocation progress events with durable refs attached.
- `packages/pam/src/services/dispatch.ts`
  - Adds `CallAgentServiceOptions.onProgress`.
  - For immediate calls, forwards progress into `InvocationRunner`.
  - For `queuePolicy=enqueue`, emits a queued progress event after spawn before awaiting completion.
- `packages/pam/src/registerCoreTools.ts`
  - Updates `pam_call_agent.execute` to accept `onUpdate`.
  - Builds bounded partial tool results with compact content text, durable refs, latest progress, and up to 40 recent normalized activities.
  - Forces updates for prepared/queued/significant events and throttles noisy stream deltas to roughly every 500ms.
- `packages/pam/src/ui/renderers.ts`
  - Renders partial PAM agent-call summaries with `agent`, `status`, `run`, `invocation`, and latest progress.

Implemented partial result shape is intentionally conservative:

```ts
{
  content: [{ type: "text", text: "PAM agent <agent> running · run=<runId> · invocation=<invocationId> · <latest>" }],
  details: {
    agent,
    status: "running" | "queued" | string,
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
      phase: "prepared" | "queued" | "sdk-event",
      eventCount,
      textLength,
      latestEvent,
      lastActivityAt
    },
    activities: [/* bounded normalized SDK events */]
  }
}
```

Validation added:

- `packages/pam/test/agent-progress.test.ts`
  - Verifies `callAgentService()` emits `prepared` refs and SDK progress callbacks.
  - Verifies registered `pam_call_agent` emits Pi `onUpdate` partial tool results in fake SDK mode.
- `packages/pam/test/renderers.test.ts`
  - Verifies partial `pam_call_agent` rows show live refs/progress instead of `tool running…`.

Validated commands:

```sh
bun run typecheck:pam
bun run typecheck:test:pam
bun run test:pam
```

Last full PAM test run passed: `264 pass`, `0 fail`.

### `pam_spawn_agent` and background tools

PAM background flow is durable but not widget-oriented:

- `pam_spawn_agent` prepares an invocation, creates a background record, spawns `backgroundInvocationRunner.ts`, and immediately returns handle IDs.
- The background runner heartbeats durable state, executes the invocation, writes a result JSON, and writes a handoff.
- `pam_agent_status` reconciles/read status and optionally final result.
- `pam_await_agent` polls status until terminal or timeout.
- `pam_interrupt_agent` and `pam_resume_agent` operate against background records.

This is functionally solid but visually follow-up driven. There is no PAM equivalent of `pi-subagents`' live async widget or completion notification message.

## Lifecycle comparison table

| Phase | Pi core capability | Minimal subagent | Full pi-subagents | PAM before first pass | PAM after first pass |
| --- | --- | --- | --- | --- | --- |
| Tool row created | `tool_execution_start` creates/marks component running | Yes | Yes | Yes | Yes |
| Live foreground update | Tool calls `onUpdate(partialResult)` | Yes, on parsed child events | Yes, rich progress snapshots | No | Yes for `pam_call_agent` |
| Current child tool visible | Renderer reads partial `details` | Yes | Yes, with current path/duration | Only after final in `activities`, not live | Latest normalized SDK/tool event live |
| Recent output visible | Partial `content`/`details` | Yes | Yes | No | Conservative metadata only; no raw text deltas streamed |
| Chain/parallel aggregation | Tool-defined detail schema | Not built-in | Yes | PAM orchestration returns final aggregate only | Still final aggregate only |
| Running animation | Renderer timer via `invalidate()` possible | Mostly update-driven | Yes | No running-result animation | Update-driven; no renderer timer yet |
| Background start | Tool can return handle immediately | N/A | Yes async mode | Yes `pam_spawn_agent` | Unchanged |
| Background live display | Extension widget/custom messages | N/A | Yes widget + notifications | No widget; status/await tools only | Unchanged |
| Final output | `tool_execution_end` final result | Yes | Yes | Yes | Yes; final shape unchanged |
| Durable refs | Tool details | Artifacts only | session/artifacts/async dirs | Strong run/task/invocation/manifest refs at final | Strong refs visible during running and final |

## Design options for PAM

### Option A — Foreground `pam_call_agent` live updates only

Status: implemented in this branch.

Implemented shape:

1. `pam_call_agent` execute accepts `onUpdate`.
2. Optional progress callbacks are threaded through:
   - `callAgentService()`
   - `InvocationRunner.runBlocking()` / `executePreparedInvocation()`
   - `SdkSessionWorkerBackend.execute()`
   - `runModelExecutor()`
   - `dispatchTaskWithSdk()`
3. A partial result is emitted after `prepareInvocation()` so the row shows run/task/invocation/manifest refs immediately.
4. Partial results are emitted from SDK session events.
5. Final result shape remains unchanged.

Actual partial details shape:

```ts
{
  agent,
  status,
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
    phase,
    eventCount,
    textLength,
    latestEvent,
    lastActivityAt
  },
  activities: recentNormalizedEvents
}
```

Throttling/security behavior:

- Prepared/queued/significant events force an immediate partial update.
- Noisy stream deltas are throttled to roughly every 500ms.
- Raw text deltas are not streamed into partial details; partials prefer counts, event types, tool names, statuses, refs, and bounded normalized activity metadata.

Renderer changes made:

- `compactProfileSummary()` now specializes partial summaries for PAM agent calls so rows can show `agent`, `status`, `run`, `invocation`, and latest progress.
- Shared toolbox rendering remains unchanged; expanded sections are still suppressed while partial.
- No spinner timer was added; animation remains update-driven for this pass.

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

Now that Option A is implemented, this is the next larger UX candidate if background invocations need live visual feedback. It introduces persistent UI state, polling, cleanup, and multi-session/stale-context concerns.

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

Original recommendation was to start with Option A; that recommendation has now been completed for `pam_call_agent`.

Why this was the right first pass:

- It used Pi's existing `onUpdate` lifecycle.
- PAM already captured SDK events; it needed a callback path, not a new subprocess parser.
- It improved the most painful foreground UX gap without designing a background widget system.
- It kept the final result shape stable for existing callers/tests.

Completed first milestone:

1. Added progress callbacks and emitted partials at `prepareInvocation()` and from SDK event subscription.
2. Kept partial content conservative: `PAM agent <agent> <status> · run=<runId> · invocation=<invocationId> · <latest event>`.
3. Updated PAM renderer summary for partial details.
4. Added tests that partial rendering shows `running`, agent, run/invocation, and latest progress instead of only `tool running…`.
5. Deferred widgets/shared-toolbox partial sections as planned.

Recommended next milestones:

1. Exercise `pam_call_agent` live updates manually in an interactive Pi session against a real (non-fake) SDK-backed child agent.
2. If users want richer expanded live detail, add an opt-in shared toolbox/profile hook for partial sections instead of changing all partial tool rendering globally.
3. Consider a `pam_spawn_agent` background widget/notification pass separately.
4. Consider a first-class `AgentProgress` model if PAM needs current-tool/recent-tool aggregation comparable to `pi-subagents`.

## Concrete implementation notes

### Tool registration signature

`registerPamTool()` already forwards all execute arguments to the tool implementation. A PAM tool can declare:

```ts
async execute(_toolCallId, params, signal, onUpdate, ctx) { ... }
```

No Pi registration change was needed for the tool to receive `onUpdate`; `registerPamTool()` already forwarded the arguments.

### Callback propagation

Actual type added in `packages/pam/src/core/types/runtime.ts`:

```ts
export interface PamInvocationProgressEvent {
  phase: "prepared" | "queued" | "started" | "sdk-event";
  status?: string;
  agent?: string;
  agentId?: Id;
  target?: "reuse" | "new" | "fork";
  queuePolicy?: "immediate" | "enqueue";
  runId?: Id;
  taskId?: Id;
  invocationId?: Id;
  manifestRef?: InvocationManifestRef;
  session?: AgentSessionRef;
  event?: Json;
  eventCount?: number;
  textLength?: number;
  updatedAt: string;
}
```

The service/runtime layers emit this internal event shape. `registerCoreTools.ts` remains responsible for converting it into Pi `onUpdate` partial `AgentToolResult` objects.

### SDK dispatch hook

`dispatchTaskWithSdk()` is the live SDK event source. Implemented hook:

```ts
export interface SdkDispatchProgressEvent {
  raw: unknown;
  normalized?: Json;
  eventCount: number;
  textLength: number;
  timestamp: string;
}

onEvent?: (event: SdkDispatchProgressEvent) => void;
```

The real SDK path calls it from `session.subscribe()` after normalizing the event. Fake SDK mode emits a representative `pam.fake_sdk_dispatch` event for deterministic tests. Low-level SDK code does not call Pi `onUpdate` directly; Pi tool-result shaping stays at the registration/tool layer.

### Renderer impact

Shared renderer behavior is unchanged: expanded sections are still suppressed while partial. The first pass only made `compactProfileSummary()` useful for partial agent calls. If we later need richer partial expanded views, add a shared/profile flag such as `renderPartialSections` or `partialSections`.

### Tests

Implemented unit tests:

- Partial PAM agent result renders `running` and includes agent/ref/progress summary.
- Final PAM agent result still renders response/refs/activity as before via existing renderer coverage.
- `callAgentService()` emits prepared refs and SDK progress callbacks in fake SDK mode.
- Registered `pam_call_agent` execute calls `onUpdate` and includes live refs/progress in partial details.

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
