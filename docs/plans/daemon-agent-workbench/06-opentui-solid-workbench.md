# OpenTUI/Solid workbench

Draft status: substantive draft.

This document defines the OpenTUI/Solid frontend architecture for the daemon agent workbench.

The workbench is a reconnectable daemon client. It does not own `AgentSessionRuntime`, Pi session binding, extension lifecycle, transcript persistence, controller leases, or durable attention state. It owns terminal rendering, local presentation state, focus/keymap modes, and user input conversion into typed daemon intents.

## Design thesis

OpenTUI/Solid should shape the frontend architecture rather than receive a mechanical port of current Pi overlays.

The frontend should be built as an OpenTUI-native workbench with:

- retained Solid component tree;
- normalized client stores;
- reducer-style event application;
- frame-batched rendering for high-rate streams;
- centralized command/keymap/mode handling;
- portal-backed dialogs, palette, toasts, and attention overlays;
- reusable component vocabulary for sessions, transcripts, composers, orchestration, context/artifact preparation, attention, and inspectors;
- deterministic `testRender` coverage from the start.

OpenCode is valuable architecture prior art for provider layering, normalized stores, keymap modes, dialogs, prompt composition, and attention UX. It is not a product blueprint for this daemon workbench.

## Responsibilities

### Daemon responsibilities

The daemon owns:

- runtime lifecycle and `runtimeGeneration` fencing;
- Pi `AgentSessionRuntime` objects;
- Pi session binding and extension bundles;
- transcript file organization and indexing;
- controller leases and observer attachments;
- event replay cursors and runtime event ordering;
- extension UI broker requests and attention persistence;
- orchestration and context/artifact service objects;
- crash/restart recovery semantics.

### Frontend responsibilities

The OpenTUI client owns:

- terminal lifecycle and rendering;
- local route/layout state;
- keymap modes and focus ownership;
- normalized display caches derived from daemon snapshots/events;
- transcript viewport state and collapse/expand UI;
- composer buffer, history, paste handling, and local autocomplete state;
- dialogs, command palette, pickers, forms, and inspectors;
- user-visible attention projection;
- typed daemon intents.

### Explicit non-responsibilities

The frontend must not:

- instantiate or retain Pi runtimes;
- rebind Pi extensions on attach/detach;
- treat local transcript rendering as canonical transcript state;
- answer controller-required requests without an active lease;
- run arbitrary daemon-provided Solid/OpenTUI components;
- silently convert daemon errors into local-only state.

## Process and bootstrap model

Startup flow:

1. Start OpenTUI renderer and enter chosen terminal mode.
2. Load local config/theme/keybindings.
3. Discover daemon via app-owned discovery file under `WORKBENCH_HOME`.
4. Autostart daemon if configured and no healthy daemon is found.
5. Authenticate with bearer token from app-owned token file.
6. Fetch daemon snapshot: protocol version, workspaces/projects, live runtimes, session files, leases, attention, jobs, replay cursor.
7. Subscribe to WebSocket event stream from the snapshot cursor.
8. Reconcile snapshot and events into normalized stores.
9. Attach as observer to selected runtime if one exists.
10. Offer controller acquisition where allowed.

Shutdown flow:

1. Flush local UI settings/history if needed.
2. Release controller lease if configured to release on exit.
3. Close WebSocket gracefully.
4. Dispose OpenTUI Solid root.
5. Restore terminal state: cursor, raw mode, mouse, paste mode, alternate/split screen.

Crash behavior:

- daemon keeps running;
- leases expire by TTL if not renewed;
- next frontend reconnects via snapshot/replay;
- stale local UI buffers are local-only unless explicitly saved.

## Provider architecture

The app should use a layered provider stack:

```text
OpenTUI renderer root
  Theme/config provider
  Daemon transport provider
  Snapshot/replay provider
  Normalized store provider
  Event ingestion + batching provider
  Command registry provider
  Keymap/mode provider
  Dialog/portal provider
  Attention projection provider
  Route/layout provider
  App shell
```

Provider responsibilities:

| Provider | Responsibility |
|---|---|
| Renderer | Own OpenTUI `CliRenderer`, terminal dimensions, resize, focus/blur, cleanup. |
| Config/theme | Load theme, keybindings, layout preferences, local-only settings. |
| Daemon transport | HTTP/WS client, auth headers, reconnect backoff, typed method calls. |
| Snapshot/replay | Bootstrap snapshot, replay cursor, duplicate/stale handling. |
| Normalized store | Runtime/session/lease/attention/job/artifact projections. |
| Event ingestion | Queue and coalesce events before Solid store updates. |
| Command registry | Named commands independent of keybindings. |
| Keymap/mode | Global shortcuts, modal layers, command palette, focus-aware dispatch. |
| Dialog/portal | Confirm/select/input/editor dialogs, overlays, toasts. |
| Attention | Derive display queues and priority groups from daemon attention state. |
| Route/layout | Selected workspace/runtime/panel, responsive layout decisions. |

Avoid binding UI components directly to WebSocket callbacks. Components read normalized stores and dispatch named commands/intents.

## Normalized client store

Suggested top-level stores:

```ts
type ClientStore = {
  connection: ConnectionState;
  workspaces: EntityStore<WorkspaceView>;
  projects: EntityStore<ProjectView>;
  runtimes: EntityStore<RuntimeView>;
  sessionFiles: EntityStore<SessionFileView>;
  transcriptEntries: EntityStore<TranscriptEntryView>;
  transcriptBySession: Record<string, string[]>;
  leases: EntityStore<LeaseView>;
  attention: EntityStore<AttentionView>;
  jobs: EntityStore<JobView>;
  orchestration: OrchestrationProjection;
  contextArtifacts: ContextArtifactProjection;
  ui: LocalUiState;
};
```

Store rules:

- daemon ids are keys;
- event reducers are idempotent where possible;
- every runtime-bound event checks `runtimeGeneration`;
- local UI state is separate from daemon projections;
- transcript content in the frontend is a projection/cache, not canonical state;
- high-rate text deltas are coalesced before updating Solid stores;
- stale events are logged and ignored, not patched into current state.

## Event ingestion and batching

OpenTUI/Solid can render serious terminal UI, but high-rate stream behavior must be shaped deliberately.

Event ingestion pipeline:

```text
WebSocket message
  ↓ validate envelope/schema
  ↓ order/dedupe by event id/cursor
  ↓ route to reducer queue
  ↓ coalesce high-rate transcript/tool/status deltas
  ↓ apply reducer batch at frame cadence
  ↓ Solid store update
  ↓ component render
```

Rules:

1. Fetch a snapshot before subscribing or reconcile immediately after subscription with cursor semantics.
2. Never apply a runtime event to a different `runtimeGeneration`.
3. Treat replayed duplicate events as normal.
4. Coalesce streaming token/text deltas per runtime/session/message.
5. Separate append-only transcript events from repaintable live status/tool progress.
6. Surface event gaps as connection/replay diagnostics.
7. Keep pure reducer tests independent of OpenTUI.

## App shell and layout

Default layout:

```text
┌────────────────────────────────────────────────────────────┐
│ top status: daemon · workspace · runtime · lease · model    │
├──────────────┬───────────────────────────────┬─────────────┤
│ left rail    │ transcript / active surface    │ inspector   │
│ runtimes     │                               │ attention   │
│ sessions     │                               │ jobs/details│
├──────────────┴───────────────────────────────┴─────────────┤
│ composer: mode · textarea · submit/takeover/status          │
└────────────────────────────────────────────────────────────┘
```

Responsive behavior:

- narrow terminal: collapse inspector/right rail into command palette or tabbed panel;
- very narrow terminal: hide left rail by default and use quick switcher;
- short terminal: compact top status and composer;
- modal surfaces use `Portal` and should not disturb transcript scroll position;
- resize events must preserve selected runtime and composer buffer.

## Component vocabulary

### App shell

- top status bar;
- connection/runtime status;
- left navigation rail;
- main content region;
- optional right inspector/attention rail;
- footer composer.

### Runtime/session list

- daemon connection state;
- live runtime state;
- controller lease badge;
- observer/controller badge;
- unread/event indicators;
- attention count;
- lost/closed/reopen affordances.

### Transcript

- message group;
- user prompt;
- streaming assistant response;
- tool-call card;
- tool-result card;
- bash/command card;
- code block;
- diff block;
- markdown block;
- collapsed/expanded details;
- error/interrupt/lost-runtime marker;
- generation boundary marker.

### Composer

- mode indicator: `prompt`, `steer`, `follow-up`, `abort-takeover`;
- multiline textarea;
- submit/newline policy;
- history;
- paste handling;
- optional autocomplete/slash-command surface;
- disabled/read-only observer state;
- acquire-control/takeover affordance;
- pending-send/error status.

### Orchestration views

- runs/jobs list;
- current task graph;
- paused/waiting approval states;
- manifest/projection viewer;
- runtime binding details;
- handoff/context preparation progress when linked.

### Context/artifact preparation views

- context bundle cards;
- captures/source lists;
- artifact cards;
- preview panes;
- export state;
- provenance metadata;
- insertion/preview actions routed through daemon intents.

### Dialogs and forms

- confirm;
- select/list picker;
- command palette;
- quick runtime/session switcher;
- settings/keybindings;
- later: input/editor dialogs.

### Attention queue

- pending requests;
- severity/priority;
- source extension/service;
- runtime/project scope;
- expiry/default action;
- controller routing state;
- unattended state;
- resolved/cancelled diagnostics.

### Inspectors

- runtime details;
- session file metadata;
- event/replay diagnostics;
- controller lease state;
- extension UI request details;
- transcript entry metadata;
- graph links/provenance.

## Transcript rendering

OpenTUI/Solid primitives such as `scrollbox`, `markdown`, `code`, `diff`, and `text` are plausible for v0. `ScrollBoxRenderable` sticky-bottom behavior is especially relevant.

Design rules:

1. Render from normalized transcript projections, not raw daemon events.
2. Keep transcript viewport state local to frontend.
3. Preserve sticky-bottom only when user is already at bottom.
4. Collapse large tool results by default.
5. Prefer bounded excerpts for extremely large outputs with explicit expand/load actions.
6. Coalesce streaming deltas before render.
7. Treat markdown/code/diff rendering cost as a measurable risk.
8. Preserve message identity across reconnect/replay to avoid scroll jumps.

Required early measurement:

- many short messages;
- long markdown messages;
- large code/diff blocks;
- high-rate streaming assistant deltas;
- long tool output with expansion/collapse;
- resize churn while streaming;
- reconnect replay during active transcript.

## Composer and input intents

The composer is a product subsystem, not a raw `textarea`.

Typed daemon intents:

| Composer mode | Intent | Meaning |
|---|---|---|
| `prompt` | `prompt` | Send normal user prompt to selected runtime. |
| `steer` | `steer` | Inject steering instruction into active runtime context. |
| `follow-up` | `follow-up` | Continue from selected transcript/session context. |
| `abort-takeover` | `abort-takeover` | Interrupt current turn and take control if policy allows. |

Composer rules:

- disabled/read-only unless client has controller lease or mode permits observer action;
- acquiring control is an explicit command;
- takeover is a distinct, visible action;
- submit/newline policy must be configurable and tested;
- bracketed paste must not accidentally submit;
- pasted large content should show a confirmation or safe insert behavior;
- local history is local unless explicitly persisted;
- composer buffer is not daemon-owned global state;
- stale sends must include runtime/generation/lease fencing.

Open implementation choice: exact default keys for submit/newline. This must be decided alongside keymap design.

## Keymap, commands, and modes

Use a central command model. Component-local key handlers should be limited to text editing and narrow widget behavior.

Command examples:

- `runtime.next` / `runtime.previous`;
- `runtime.acquireControl`;
- `runtime.releaseControl`;
- `runtime.takeover`;
- `composer.submit`;
- `composer.mode.prompt`;
- `composer.mode.steer`;
- `palette.open`;
- `attention.open`;
- `attention.respond`;
- `dialog.confirm` / `dialog.cancel`;
- `transcript.scrollUp` / `transcript.scrollDown` / `transcript.stickyBottom`;
- `inspector.toggle`.

Mode layers:

- normal/navigation;
- composer focus;
- command palette;
- modal dialog;
- select/list picker;
- attention detail;
- text editor/input later.

Rules:

1. A modal mode owns escape/enter/tab until dismissed.
2. Composer mode owns printable text and editing keys.
3. Global navigation commands should not fire inside text editing unless explicitly chorded.
4. Keybindings are user-configurable by command name.
5. Conflicts are validated at startup/config load.

## Dialogs, portals, and brokered UI

Use `Portal` for:

- command palette;
- modal confirm/select dialogs;
- toasts;
- attention popovers;
- later editor/input overlays.

Brokered daemon UI requests from `07-extension-ui-broker-and-attention.md` render through the same component primitives as local UI. A daemon `confirm` should use the same confirm dialog as a local destructive action. A daemon `select` should use the same picker/list primitive as the command palette where possible.

Do not allow daemon services to send arbitrary Solid/OpenTUI components. Declarative, schema-validated request specs map to workbench-owned components.

Trusted local workbench plugins, if supported later, are a separate local trust boundary and not part of daemon-brokered UI.

## Attention projection

The daemon is the durable owner of attention items. The frontend presents a projection based on:

- current workspace/project;
- selected runtime/session;
- controller vs observer state;
- current mode/dialog focus;
- priority/severity;
- deadline/default action;
- focus/blur and notification policy.

Frontend behavior:

- show high-severity blocking requests prominently;
- show observer-readable requests without response controls when no lease exists;
- allow acquire-control flow from eligible attention items;
- group noisy low-priority notifications;
- display expired/cancelled diagnostics clearly;
- never drop daemon attention state locally without daemon acknowledgement.

## Controller and observer UX

Controller/observer state must be visible at all times.

Required UI states:

- no runtime selected;
- runtime closed/lost;
- observing live runtime;
- controller lease active;
- controller lease expiring/renewing;
- controller lease lost/expired;
- takeover available;
- takeover denied by policy;
- stale runtime generation.

Actions:

- acquire control;
- release control;
- request/take over control;
- respond to brokered UI request;
- send prompt/steer/follow-up;
- abort/takeover current turn when allowed.

Every control action sent to the daemon must include runtime id, runtime generation, client id, lease id when required, and intent id/idempotency token.

## Reconnect and replay UX

Connection states:

- discovering daemon;
- autostarting daemon;
- authenticating;
- fetching snapshot;
- connected/live;
- reconnecting;
- replaying events;
- degraded/gap detected;
- daemon restarted;
- incompatible protocol;
- offline.

UI rules:

1. Preserve local route/selection/composer buffer during short reconnects.
2. Disable controller actions while lease state is unknown.
3. Show replay progress only when noticeable.
4. Mark runtimes lost if daemon reports crash/restart semantics.
5. Reject or retry stale sends explicitly; never pretend they succeeded.
6. Use snapshot reconciliation to repair local store after reconnect.
7. Surface protocol version mismatch with upgrade instructions.

## Renderer lifecycle

OpenTUI owns global terminal state. The workbench must treat renderer lifecycle as production-critical.

Decisions/spikes needed:

- alternate screen vs split screen behavior;
- mouse enablement;
- bracketed paste enablement;
- focus/blur notifications;
- terminal notifications/sounds;
- cursor visibility and shape;
- cleanup on normal exit, error, and signal;
- external output/log behavior while renderer is active.

Testing must include terminal restoration smoke tests, not only component tests.

## Packaging and runtime notes

OpenTUI/Solid expects JSX integration using `@opentui/solid` as JSX import source and examples lean on Bun preload (`@opentui/solid/preload`). Before implementation hardens, validate:

- package/runtime choice for the new workbench repo or package;
- TypeScript/JSX config;
- Bun vs Node compatibility expectations;
- test runner support for `testRender`;
- packaging/distribution of native OpenTUI dependencies;
- CI environment requirements.

This is an early spike, not a late build-system cleanup.

## Version cuts

### v0

- daemon discovery/autostart/connect;
- snapshot + event subscription;
- one workspace/project view;
- runtime/session list;
- active transcript view;
- composer with explicit input modes: `prompt`, `steer`, `follow-up`, `abort-takeover`;
- mode availability gated by runtime state/profile and surfaced as accepted/rejected daemon responses;
- observer/controller lease display;
- acquire/release control;
- reconnect UI;
- basic attention/error list;
- deterministic fake-daemon UI tests.

### v0.5

- brokered `notify`, `status`, `confirm`, `select` rendering;
- command palette;
- central keymap/mode model;
- attention response flows;
- high-rate delta batching proof;
- large transcript proof;
- reconnect/replay hardening.

### v1+

- input/editor broker requests;
- richer orchestration graph views;
- richer context/artifact preparation views;
- trusted local plugin slots if product/security model allows;
- advanced search/semantic context views;
- graph-native transcript UX.

## Required spikes before freezing UI architecture

1. **OpenTUI/Solid packaging spike** — prove JSX import source, preload/runtime, test runner, and distribution path.
2. **Minimal daemon-client app** — fake daemon snapshot/events, runtime list, transcript, composer, reconnect.
3. **Textarea/composer spike** — controlled content, submit/newline, paste, history, disabled observer mode, modal interactions.
4. **Large transcript spike** — realistic transcript sizes, markdown/code/diff/tool output, scroll behavior, resize.
5. **High-rate delta batching spike** — direct updates vs frame-batched reducers.
6. **Reconnect/replay spike** — overlapping replay, duplicate events, daemon restart, stale generations.
7. **Keymap/mode/dialog spike** — command palette, confirm/select, escape/enter/tab ownership.
8. **Brokered confirm/select spike** — daemon request lifecycle through UI response.
9. **Attention policy spike** — focus/blur, terminal notifications, grouping, expiry/defaults.
10. **Renderer lifecycle smoke** — start/exit/crash cleanup, resize, mouse/paste restoration.

## Acceptance criteria

The OpenTUI/Solid frontend architecture is ready for implementation when:

1. the frontend can reconnect to daemon state without owning runtime lifecycle;
2. normalized stores and reducers handle snapshot/replay/idempotence/generation fencing;
3. composer actions map to typed daemon intents and enforce controller state;
4. keybindings are command-based and mode-aware;
5. brokered UI requests render through declarative workbench-owned components;
6. attention is projected from daemon state and not locally canonical;
7. transcript rendering has measured behavior under realistic large/high-rate cases;
8. terminal lifecycle cleanup is tested;
9. packaging/runtime/tooling assumptions are proven;
10. deterministic fake-daemon OpenTUI tests cover core flows.

## Risks and open questions

| Risk/question | Status |
|---|---|
| Large transcript performance | Unproven; requires spike. |
| High-rate Solid store churn | Mitigate with event batching; requires measurement. |
| Textarea submit/newline/paste semantics | Product-critical; requires spike. |
| Focus/keybinding fragmentation | Mitigate with central command/mode model. |
| Reconnect/replay correctness | Requires protocol/reducer/UI tests. |
| Daemon/client ownership drift | Keep runtime lifecycle out of frontend. |
| Extension UI overreach | Keep daemon-brokered UI declarative; trusted plugins are separate. |
| Terminal lifecycle global state | Requires smoke tests and cleanup discipline. |
| Bun/OpenTUI packaging assumptions | Requires early tooling spike. |
