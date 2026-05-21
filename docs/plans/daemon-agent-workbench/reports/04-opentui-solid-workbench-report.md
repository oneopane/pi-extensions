# OpenTUI/Solid daemon-client workbench report

## Executive recommendation

Build the OpenTUI/Solid workbench as a thin, reconnectable client for the global Pi session daemon. Do **not** port the older in-process OpenTUI RFC. The frontend should own no `AgentSessionRuntime`, no Pi `ExtensionUIContext`, no PAM durable state, and no direct session JSONL parsing except as optional debug display. Its job is to render daemon projections, manage local keyboard/UI state, acquire/release controller leases, answer brokered UI requests, and send explicit input-intent commands to the daemon.

The v0 should intentionally be narrower than a native Pi TUI clone:

- session list + live status;
- one attached transcript/editor view;
- running jobs/PAM runs panel;
- attention queue for permission/dialog/form requests;
- explicit input mode/profile indicator;
- controller/observer lease UX;
- reconnect and event replay.

Aggressive critique: this architecture only works if the daemon protocol is designed as a product API, not as a wrapper around Pi RPC JSONL. The frontend will fail if it has to infer session state from raw Pi events, coordinate leases out-of-band, or emulate arbitrary third-party extension UI. The daemon must publish stable projections and broker UI requests in structured forms.

## 1. Proposed OpenTUI/Solid app architecture

### Process model

```text
opentui-solid-workbench
  auto-start/connects daemon
  HTTP bootstrap + WebSocket event stream
  Solid stores/projectors
  OpenTUI/Solid component tree
  sends daemon commands with controller lease token
```

Recommended frontend modules:

```text
src/
  main.tsx                         OpenTUI/Solid render entry
  daemon/
    client.ts                      HTTP + WebSocket client
    autostart.ts                   daemon discovery/start policy
    protocol.ts                    generated or hand-written API types
    replay.ts                      sequence cursor and reconnect logic
  state/
    root-store.ts                  Solid stores; normalized entities
    projections.ts                 event reducers/projectors
    leases.ts                      controller/observer lease state
    input-mode.ts                  prompt/steer/follow-up/abort-takeover state
  components/
    App.tsx
    SessionList.tsx
    SessionPane.tsx
    Transcript.tsx
    Composer.tsx
    JobsPanel.tsx
    AttentionQueue.tsx
    ModeProfileBar.tsx
    LeaseBanner.tsx
    DialogOverlay.tsx
    StatusFooter.tsx
  testing/
    fake-daemon.ts
    render-harness.tsx
```

### Daemon API expectations

The frontend needs these daemon-side primitives:

- `GET /v0/bootstrap`: daemon identity, protocol version, workspaces, initial sessions, current client permissions.
- `POST /v0/sessions`: create/open daemon-owned Pi runtime.
- `GET /v0/sessions`: list sessions with status and workspace/project metadata.
- `GET /v0/sessions/:id/snapshot`: transcript/projection snapshot plus last event sequence.
- `WS /v0/events?cursor=...`: ordered events across sessions/jobs/attention/leases.
- `POST /v0/sessions/:id/input`: `{ mode, text, images?, leaseToken?, profileId? }`.
- `POST /v0/sessions/:id/lease/acquire|renew|release`: controller lease with fencing token.
- `POST /v0/attention/:requestId/respond`: answer brokered UI request.
- `POST /v0/sessions/:id/abort-takeover`: force/abort path, explicitly audited.

Do not expose “whatever Pi event happened” as the only API. The frontend needs daemon projections such as `SessionSummary`, `TranscriptEntry`, `RunningJob`, `PamRunSummary`, `AttentionRequest`, and `ControllerLease`.

## 2. Component tree / layout sketch

Use OpenTUI Solid as the primary composition layer:

```tsx
<App>
  <box flexDirection="column" height="100%">
    <TopBar daemonStatus workspace profile lease />
    <box flexDirection="row" flexGrow={1}>
      <SessionList />
      <SessionPane>
        <Transcript />
        <Composer />
      </SessionPane>
      <RightRail>
        <JobsPanel />
        <PamRunsPanel />
        <AttentionQueue />
      </RightRail>
    </box>
    <ModeProfileBar />
    <StatusFooter />
    <DialogOverlay />
  </box>
</App>
```

Suggested layout:

```text
┌ daemon/workspace/profile/status ─────────────────────────────────────────┐
│ sessions       │ attached session transcript                  │ jobs/PAM │
│                │                                              │ attention│
│ ○ idle a       │ user/assistant/tool events                   │ queue    │
│ ● running b    │ sticky-scroll transcript                     │          │
│ ◌ observer c   │                                              │          │
├────────────────┴──────────────────────────────────────────────┴──────────┤
│ mode: steer | profile: repo-edit | controller: you | queue: 1 follow-up   │
│ composer textarea                                                        │
└───────────────────────────────────────────────────────────────────────────┘
```

OpenTUI/Solid primitives to use:

- `scrollbox` with `stickyScroll` / `stickyStart="bottom"` for transcript and job logs.
- `textarea` for composer and multiline UI responses.
- `select` / `tab_select` for session pickers, mode switches, and dialog choices.
- `Portal` or absolute-positioned `box` for modal attention/dialog overlays.
- `For`, `Show`, `Switch`, `ErrorBoundary` for reactive UI, with tests around collection ordering.

## 3. State management model for daemon streams

Use a normalized Solid store fed by deterministic reducers:

```ts
type RootState = {
  daemon: { connected: boolean; lastSeq?: number; error?: string };
  sessionsById: Record<string, SessionSummary>;
  attachedSessionId?: string;
  transcriptsBySession: Record<string, TranscriptProjection>;
  jobsById: Record<string, JobSummary>;
  pamRunsById: Record<string, PamRunSummary>;
  attentionById: Record<string, AttentionRequest>;
  leasesBySession: Record<string, ControllerLease>;
  input: { mode: InputMode; draft: string; profileId?: string };
};
```

Required stream semantics:

1. Every daemon event has a monotonic `seq` and stable `eventId`.
2. Client records last applied `seq`.
3. On reconnect, client requests replay from `seq + 1`.
4. If replay is unavailable, client reloads snapshots and resets projections.
5. Reducers are idempotent by `eventId`.
6. Session transcript events are separate from session summary events, but both reference the same daemon `sessionId`.

Important distinction: transcript projection is not Pi JSONL. Pi JSONL remains canonical for Pi conversation persistence, while daemon metadata/links/projections are separately persisted and replayed.

## 4. Keyboard/input mode design

The UI must make input delivery explicit, because daemon-owned sessions can be idle, streaming, or controlled by another client.

Recommended modes:

- `prompt`: send a new user prompt when idle; if streaming, require explicit confirmation or switch mode.
- `steer`: queue steering while agent is active.
- `follow-up`: queue after current work completes.
- `abort-takeover`: acquire/force controller lease, abort current operation, then submit takeover instruction.

Suggested keybindings for v0:

- `enter`: submit with current mode.
- `shift+enter` or `meta+enter`: newline, depending on Textarea keybinding spike outcome.
- `ctrl+m` or `tab` in mode bar: cycle input mode.
- `ctrl+l`: acquire/release controller lease.
- `escape`: local cancel; if streaming and controller, offer abort.
- `ctrl+r`: reconnect/reload snapshot.

Lease UX rules:

- Observers can type drafts but cannot submit without acquiring controller lease.
- If another controller exists, submit opens a “request/take over?” attention dialog.
- Every mutating command includes a lease token. The daemon rejects stale tokens.
- Lease renewal should be visible but unobtrusive; lost lease should disable composer submission immediately.

## 5. How attention/UI requests appear

Treat attention as a first-class daemon projection, not as transient terminal prompts.

Examples:

- permission gate: allow/block tool call;
- extension dialog: select/confirm/input/editor;
- PAM approval/checkpoint/retry decision;
- failed job requiring user action;
- controller takeover request.

Attention request model:

```ts
type AttentionRequest = {
  id: string;
  sessionId?: string;
  runId?: string;
  kind: "confirm" | "select" | "input" | "editor" | "approval" | "notification";
  title: string;
  body?: string;
  options?: Array<{ id: string; label: string; danger?: boolean }>;
  defaultResponse?: unknown;
  requiresController?: boolean;
  deadlineMs?: number;
  status: "open" | "answered" | "expired" | "cancelled";
};
```

UI behavior:

- Right rail lists all open attention requests, sorted by severity/deadline.
- Requests tied to attached session can also open a modal overlay.
- Notifications are non-blocking rows/toasts, not modal by default.
- Dialog answers are sent to daemon with request id and lease token if required.
- Observers can view attention but cannot answer controller-required requests without lease.

This is where arbitrary third-party extension compatibility should be constrained. Curated extension bundles should emit structured daemon-brokered UI requests rather than Pi TUI component factories.

## 6. Testing strategy using OpenTUI/Solid utilities

Use `@opentui/solid` `testRender()` and core testing utilities:

- `testRender(() => <App />, { width, height })` for component snapshots.
- `mockInput.typeText`, `pressEnter`, `pressArrow`, `pressTab`, `pasteBracketedText` for keyboard flows.
- `captureCharFrame()` for targeted assertions.
- `captureSpans()` for style/cursor-sensitive checks.
- `resize()` for layout robustness.
- fake daemon WebSocket/HTTP server or in-process fake client for deterministic event streams.

High-value tests:

1. Bootstrap renders disconnected/connecting/connected states.
2. Two daemon sessions appear; status updates live.
3. Attaching to a session loads snapshot and applies replay events.
4. Transcript streaming mutates one assistant entry, not duplicate entries.
5. Composer sends `prompt`, `steer`, `follow-up`, and `abort-takeover` payloads exactly.
6. Observer cannot submit; controller can; stale lease token rejection updates UI.
7. Attention confirm/select/input/editor requests render and respond.
8. Frontend restart uses saved daemon endpoint + replay cursor or reloads snapshot.
9. Resize at 40x12, 80x24, 120x40 keeps session list/composer usable.
10. Reordered session list and attention queue remain correctly ordered; Solid `<For>` behavior should be regression-tested.

Avoid real model tests. Use fake daemon events and, where Pi behavior is necessary, dummy-model deterministic sessions behind daemon-level tests.

## 7. Which parts of the old RFC are obsolete

Obsolete:

- Frontend as in-process Pi SDK host owning one `AgentSessionRuntime`.
- `session.bindExtensions()` from the frontend.
- Frontend-managed session replacement/rebinding lifecycle.
- Full `ExtensionUIContext` compatibility as a frontend responsibility.
- ANSI-to-OpenTUI bridge for arbitrary Pi TUI components as a v0 requirement.
- Wrapping arbitrary Pi custom tool/message renderers in OpenTUI.
- Native Pi TUI parity as a product goal.
- `split-footer` vs `alternate-screen` debate as a central architecture decision.

Reusable as historical context:

- OpenTUI timeline/editor/dialog layout ideas.
- `scrollbox` sticky-bottom transcript pattern.
- Dialog return semantics from Pi RPC/extension docs.
- OpenTUI testing approach.
- Key event and Textarea caveats.
- The conclusion that RPC/simple serialized UI is a useful minimum compatibility checklist.

## 8. OpenTUI/Solid limitations requiring code spikes

Required spikes before committing v0 schedule:

1. **Controlled textarea behavior**: verify setting draft text, reading `plainText`, custom submit/newline keybindings, multiline paste, and cursor retention under reactive updates.
2. **Transcript scale**: Solid children inside `scrollbox` still exist even with viewport culling. Test 5k+ transcript entries and decide whether app-level virtualization/windowing is needed.
3. **Collection reordering**: Solid/OpenTUI tests include ordering regressions around dynamic collections. Session/attention lists need stable ids and targeted tests.
4. **Overlay focus**: prove absolute-positioned modal/Portal overlays can trap focus, restore prior focus, and not leak key handlers.
5. **WebSocket event rate**: measure high-frequency text deltas. May need coalescing/batching into animation frames.
6. **Reconnect replay UX**: fake daemon disconnect/reconnect, snapshot reset, and stale event dedupe.
7. **Keybinding portability**: OpenTUI reports `return`, `linefeed`, Kitty protocol variants, meta/shift combinations. Decide exact submit/newline bindings.
8. **Terminal lifecycle**: destroy/restart without terminal corruption; use existing destroy-race tests as warning.

Bun-only should be assumed for v0 because OpenTUI is documented and tested primarily under Bun.

## 9. Recommended v0 frontend implementation plan

1. Define minimal daemon protocol types for bootstrap, sessions, transcript events, jobs, attention, leases, and input commands.
2. Build fake daemon client first; do not wait for real daemon implementation to test UI.
3. Create OpenTUI/Solid shell with session list, transcript scrollbox, right rail, footer, and composer.
4. Implement normalized Solid store and deterministic event reducers.
5. Implement attach-to-session snapshot + replay cursor model.
6. Implement explicit input mode sending with exact payload tests.
7. Implement controller lease display, acquire/release/renew, and stale-token rejection handling.
8. Implement attention queue and confirm/select/input/editor overlays.
9. Add reconnect/restart persistence for daemon endpoint and last attached session.
10. Only after v0 works, evaluate richer extension UI and profile/bundle mutation semantics.

## Key risks

- The daemon protocol may under-specify projections and force the UI to reverse-engineer Pi/PAM internals.
- Lease semantics can become unsafe without fencing tokens and expiry/renewal rules.
- “Abort-takeover” is product-dangerous; it needs audit logs and unmistakable UI.
- Large transcripts may exceed practical Solid/OpenTUI child counts unless virtualized.
- Curated extension bundles must be strict; arbitrary Pi TUI component compatibility would drag the design back to the obsolete RFC.
