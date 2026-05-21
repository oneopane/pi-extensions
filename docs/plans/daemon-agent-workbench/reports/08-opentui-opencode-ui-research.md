# OpenTUI/OpenCode UI research report

## Executive summary

OpenTUI/Solid is a credible frontend substrate for a daemon-based agent workbench, but it should shape the UI architecture rather than receive a mechanical port of existing Pi overlays. Its strengths are a Solid-native retained tree, terminal primitives, deterministic test renderer, keyboard/paste/mouse handling, portals, and enough low-level renderer control to build a serious TUI. Its weak points for this RFC are less about missing widgets and more about unproven behavior under large transcripts, high-rate streaming updates, reconnect/replay churn, and complex focus/keybinding ownership.

OpenCode is the better design input for product architecture. Its TUI demonstrates the patterns this workbench should copy selectively: provider/context layering, normalized stores, event batching, keymap layers and modes, command palette, reusable dialog/select primitives, a serious prompt component, and attention handling. It also shows what not to adopt wholesale: its trusted Solid plugin/slot model is too permissive for daemon-brokered extension UI, and its current session/product model is not the same as a Pi daemon supervising multiple live `AgentSessionRuntime` objects.

The workbench should be specified as a reconnectable OpenTUI/Solid client. The daemon remains owner of live runtime state, controller leases, replay state, extension UI requests, and persistent attention queues. The frontend should send typed input intents (`prompt`, `steer`, `follow-up`, `abort-takeover`) and render daemon snapshots/events. It should not own agent runtime lifecycle or accept arbitrary daemon-provided Solid components.

Recommended direction:

- Build an OpenTUI-native component system: app shell, panels, transcript entries, composer, command palette, forms, dialogs, pickers, attention queue, job/run views, artifact/context preparation views, and inspectors.
- Use normalized frontend stores plus reducer-style event application and render batching.
- Use OpenCode-style keymap layers/modes, but map commands to daemon intents and local UI state explicitly.
- Use brokered, declarative extension UI request specs for v0.5 (`notify`, status, `confirm`, `select`; later `input`, `editor`).
- Treat OpenTUI testing as a first-class harness: pure reducers/protocol tests, fake-daemon `testRender` UI tests, mocked input/paste/resize tests, reconnect/replay tests, and a small real-renderer smoke layer.

## OpenTUI/Solid API findings

### Entrypoints and renderer ownership

OpenTUI/Solid exposes a Solid entrypoint roughly shaped as `render(() => <App />, rendererOrConfig?)`. It either creates or accepts a `CliRenderer`, attaches the animation engine, and mounts a Solid root under a renderer context. This is a good fit for a client process that owns terminal rendering but not agent execution.

Design implication: the workbench frontend should own only terminal concerns: layout, focus, keyboard modes, local presentation state, and display-side caches. The daemon should own live runtime lifecycle, stream identity, replay, extension request lifecycle, and controller lease state.

OpenTUI core renderer responsibilities include terminal setup, alternate/split screen behavior, raw input, mouse support, paste handling, resize, focus/blur, cursor state, notifications, and cleanup. These global terminal side effects make lifecycle correctness important. The RFC should explicitly cover renderer startup, teardown, reconnect, and crash behavior instead of assuming the frontend can be restarted casually.

### Solid configuration

The Solid package expects JSX to be compiled with `@opentui/solid` as the JSX import source. Its docs recommend a Bun preload (`@opentui/solid/preload`) for the Solid integration. Before implementation, the pi-extensions package/tooling choice must be validated. If this workbench is not Bun-only, packaging and test execution need a concrete compatibility plan.

### Intrinsic primitives

The Solid intrinsic component catalogue includes useful terminal building blocks:

- layout/display: `box`, `scrollbox`, `text`;
- rich content: `markdown`, `code`, `diff`, `line_number`;
- input: `input`, `textarea`, `select`, `tab_select`;
- decorative/specialized: `ascii_font`;
- inline text modifiers: `span`, `strong`/`b`, `em`/`i`, `u`, `br`, `a`.

These are enough for a v0 workbench without inventing a custom renderable layer early. Custom renderables via `extend` are available, but the RFC should bias toward stock primitives until the transcript/performance spikes prove a real need.

### Hooks and dynamic composition

Useful Solid APIs include `useRenderer`, `onResize`, `useTerminalDimensions`, `useKeyboard`, `Portal`, `Dynamic`, `extend`, and `getComponentCatalogue`.

Design implications:

- `Portal` should be the basis for modal overlays, global command palette, toasts, and attention popovers.
- `useTerminalDimensions`/`onResize` should drive responsive panel collapse rules.
- `useKeyboard` is useful locally, but app-wide commands should be centralized through a keymap/mode layer rather than scattered per component.
- `Dynamic` is suitable for rendering daemon-approved component kinds, but not arbitrary extension code.

### Keyboard, paste, and text editing

OpenTUI key events expose key name, modifier booleans, event type, source, raw input, and `preventDefault`/`stopPropagation`. Paste support includes `PasteEvent`, paste-byte decoding, and bracketed paste utilities. Text editing is backed by `TextareaRenderable`/`EditBufferRenderable`, with movement, selection, newline, undo/redo, submit behavior, focus/blur, cursor handling, traits, and content-change hooks.

This is promising but risky. The workbench needs prompt semantics that are product-specific: submit vs newline, history traversal, slash commands, autocomplete, paste handling, multiline editing, controller/observer gating, and modal keymap conflicts. The RFC should not assume a default textarea behavior will be correct. This should be an early spike and test suite.

### Transcript rendering

`ScrollBoxRenderable` supports sticky-bottom scrolling and viewport culling. Existing tests cover sticky scroll behavior. This makes it a plausible transcript container, but it does not by itself prove that a multi-hour agent transcript with high-rate streaming deltas will remain responsive.

The RFC should treat transcript rendering as unproven until measured with realistic inputs: many messages, long markdown/code blocks, tool-call expansion/collapse, live delta streaming, resize churn, and reconnect replay.

### Test renderer

OpenTUI provides `testRender(() => <App />, options?)`, built on `createTestRenderer`. The harness supports mocked input, mocked mouse, render ticks, flushing, frame waiting, visual idle waiting, character-frame capture, span capture, resize, external output, and native stats. Mock keyboard helpers cover typing, common keys, arrows, enter, tab, escape, backspace, modifiers, and bracketed paste.

This is a major advantage. It means the workbench can have deterministic UI tests without launching a real terminal for every case. The RFC should explicitly require fake-daemon UI tests built on this harness.

## OpenCode architecture findings

### App structure and provider stack

OpenCode's TUI entrypoint constructs an OpenTUI/Solid app around renderer creation, keymap setup, SDK access, sync providers, route state, dialogs, local state, theme, and app-wide context. This is the right architectural shape for the daemon workbench: a thin app shell that layers providers and renders route/components from normalized state.

The workbench should adopt the pattern, not the product model. OpenCode's SDK/project/session assumptions are not a one-to-one match for a daemon that manages multiple live Pi runtimes and reconnectable clients.

### Attach/client model

OpenCode includes an attach flow that connects a TUI to an already-running server. This is useful prior art for a daemon client. The Pi workbench should similarly treat connection bootstrap as: discover/autostart daemon, fetch snapshot, subscribe to events, reconcile local normalized state, and begin sending explicit intents only after lease/session state is known.

### State synchronization

OpenCode uses Solid stores and context providers for SDK/sync/project/local state. Its event source batches global events into Solid updates at about frame cadence rather than applying every event directly. Sync providers fetch snapshots, subscribe to events, and update normalized stores with producer/reconcile patterns.

This should be copied in spirit. The daemon workbench needs reducers that can handle:

- initial snapshots;
- ordered event streams;
- replay after reconnect;
- duplicate/stale events;
- `runtimeGeneration` fencing;
- controller lease changes;
- high-rate text/tool deltas;
- attention request updates.

Do not bind UI directly to WebSocket callbacks. Use a batching event ingestion layer and pure reducers where possible.

### Routes, transcript, and panels

OpenCode's main session route uses `scrollbox`, `markdown`, `code`, `text`, a spinner, prompt component, and auxiliary panels. This confirms that OpenTUI/Solid can support the basic shape of an agent session UI: transcript center, composer, side panels, live status, and dialogs.

The daemon workbench should broaden this into a multi-session workbench shell: runtime/session list, active transcript, composer, orchestration jobs/runs, artifact/context preparation surfaces, attention queue, and inspectors.

### Prompt component

OpenCode's prompt wraps `TextareaRenderable` and layers focus/traits, autocomplete, paste behavior, history, stash, submit behavior, status display, and keymap integration. This is a strong signal that prompt UX should be treated as a component subsystem, not a raw `textarea` dropped into the layout.

For Pi, the prompt/composer must also encode controller/observer state and daemon intent routing:

- disabled/read-only when the client lacks control;
- explicit controller takeover/abort affordances;
- prompt vs steer vs follow-up mode;
- queued/unattended extension prompts;
- clear multiline submit/newline policy.

### Keymap and dialogs

OpenCode uses `@opentui/keymap`, keymap layers, a mode stack, command registration, a command palette, and modal dialog integration. This is exactly the kind of structure the workbench needs to avoid focus and shortcut conflicts.

The RFC should make configurable command bindings part of the UI architecture. Component-local key handlers should be limited to text-editing and narrow widget behavior. Global navigation, lease actions, command palette, prompt submission, dialog confirmation, and attention actions should go through named commands and modes.

OpenCode's dialog/select/toast primitives are good design inputs: absolute modal overlay boxes, dim background, dialog stack/provider, mode stack interaction, reusable select/confirm components, and toast display.

### Attention handling

OpenCode handles focus/blur, terminal notifications, sounds, and attention policy. The daemon workbench needs a stricter model because attention requests may originate from daemon-side extension UI brokers and may outlive any attached frontend.

The daemon should persist attention items and project them to clients. The frontend should decide how to present them based on focus, current mode, controller lease, and priority, but it should not be the durable owner.

### Direct run mode and split footer

OpenCode's direct `run` mode uses a split-footer architecture: append-only scrollback plus a repaintable footer, with retained scrollback surfaces for streaming markdown/code/tool progress. It also includes stream transport machinery for bootstrap/replay and stale-turn protection.

This is relevant as a performance and streaming reference, but not necessarily the right workbench shape. A full workbench likely needs retained interactive panels rather than only scrollback plus footer. Still, the concepts to copy are:

- coalesced streaming updates;
- explicit stale-turn/generation checks;
- separation between append-only transcript state and repaintable live status;
- replay/bootstrap discipline.

### Plugin and slot model

OpenCode's TUI plugin model uses trusted Solid runtime plugins and slots. OpenTUI also has a Solid slot registry with append/replace/single-winner modes, ordered plugins, setup/dispose hooks, and error boundaries.

This is valuable prior art for curated local extensibility, but it is too broad for daemon-brokered extension UI. A plugin that can run Solid render code in the frontend has the frontend's trust level. That is not equivalent to a daemon service asking the UI to show a confirmation or select list.

The RFC should separate:

1. trusted, installed, local workbench plugins/components, if any; from
2. daemon-brokered extension UI requests encoded as declarative, schema-validated specs.

## Testing setup/harness

The test plan should have layers.

### 1. Pure protocol and reducer tests

Most daemon/client correctness should be tested without OpenTUI:

- snapshot and event reducer behavior;
- replay ordering and idempotence;
- stale `runtimeGeneration` rejection;
- controller lease races;
- extension request lifecycle;
- attention queue projection;
- high-rate delta coalescing decisions.

These tests should use deterministic fake daemon events and require no real providers, real API keys, or terminal rendering.

### 2. OpenTUI/Solid fake-daemon UI tests

Use `testRender`/`createTestRenderer` to mount the app against a fake daemon transport. Cover:

- initial connection/snapshot render;
- runtime/session switching;
- transcript append and sticky-bottom behavior;
- composer disabled/enabled under observer/controller states;
- submit/newline behavior;
- command palette and modal modes;
- confirm/select broker round trips;
- attention item display and dismissal;
- reconnect snapshot/replay UI transitions.

Assertions should use span/character-frame capture sparingly but deliberately. Prefer semantic test handles where available, and use visual snapshots for layout regressions that matter.

### 3. Input, paste, resize, and focus tests

Use mock keyboard and paste helpers for:

- multiline paste into composer;
- bracketed paste handling;
- enter vs shift-enter or configured alternatives;
- escape behavior across prompt, modal, command palette, and transcript focus;
- terminal resize and panel collapse;
- focus/blur notification policy.

### 4. Stream/reconnect tests

Use fake event streams to test:

- disconnect during streaming text;
- replay that overlaps already-applied events;
- daemon restart with new runtime generation;
- abandoned controller lease;
- stale follow-up/abort commands;
- duplicated extension UI request events.

### 5. Real renderer smoke tests

Keep this layer small. It should validate that the renderer starts, enters/leaves terminal modes cleanly, accepts a real keyboard path, handles resize, and exits without corrupting the terminal. This should not replace deterministic `testRender` coverage.

## Component system

The workbench needs a designed OpenTUI-native component vocabulary. Suggested v0 component families:

- **App shell:** top status bar, connection/runtime status, left navigation rail, main region, optional right inspector, footer/composer.
- **Runtime/session list:** daemon connection, live runtime status, controller lease badge, unread/attention indicators.
- **Transcript:** message groups, streaming assistant response, tool-call card, tool-result card, code block, diff block, markdown block, collapsed/expanded details, error/interrupt marker.
- **Composer:** mode indicator (`prompt`, `steer`, `follow-up`, `abort-takeover`), multiline textarea, submit policy, history, paste handling, disabled/read-only state, controller acquisition affordance.
- **Orchestration views:** runs/jobs list, current task graph, paused/waiting states, handoff/context preparation progress.
- **Artifact/context preparation:** artifact cards, selected context packs, file/reference lists, preview panes, status/provenance metadata.
- **Dialogs and forms:** confirm, select, input, editor preview, command palette, quick switcher, settings/keybindings.
- **Attention queue:** pending requests, priority/severity, source, expiry/default action, controller routing state, unattended state.
- **Inspectors:** runtime details, event/replay diagnostics, lease state, extension request details, transcript metadata.

This vocabulary should be shared by core product surfaces and brokered extension requests. A daemon `confirm` request should render through the same confirm dialog component as a local confirmation. A daemon `select` request should render through the same picker/list primitive as the command palette where possible.

The component system should not be framed around PAM or Prompt Workbench as product boundaries. Those are prior art. The neutral product domains are agent orchestration and context/artifact preparation.

## Constrained UI-extension model

The daemon-brokered UI model should be constrained, typed, and declarative.

### v0.5 supported request types

Recommended initial request types:

- `notify`: informational event with priority, source, optional action links, and persistence policy;
- `status`: durable or scoped status item for a runtime/job/extension;
- `confirm`: title/body/options/default/timeout/destructive flag;
- `select`: list or grouped list with labels, descriptions, optional metadata, selection cardinality, default, and timeout.

Later request types can include `input` and `editor`, but only after prompt/editor ownership is proven.

### Required request fields

Each brokered request should include:

- schema version;
- stable request id;
- source extension/service id;
- runtime/session/job scope;
- priority/severity;
- routing policy: controller only, any attached client, background queue, or unattended default;
- deadline/timeout and default action;
- persistence policy;
- cancellation/update semantics;
- capability requirements;
- accessible text labels and concise descriptions.

### Disallowed by default

Do not support daemon-provided arbitrary Solid components, arbitrary OpenTUI render trees, arbitrary JS callbacks, or generic `ctx.ui.custom()` compatibility in the daemon protocol. If diagnostics are needed, report that custom UI is unsupported and include the extension id, requested surface, and fallback behavior.

### Trusted local plugins

If the workbench later supports trusted local plugins, use an explicit plugin installation/trust boundary. OpenCode/OpenTUI slot registries are useful for this separate layer, especially for curated append/replace slots. They should not be confused with daemon-brokered UI requests.

## Risks/unknowns

1. **Transcript scale is unproven.** `scrollbox` and markdown/code renderables may be adequate, but large live transcripts need measurement.
2. **High-rate stream rendering may churn Solid.** Event batching is required; direct per-token store updates are risky.
3. **Textarea semantics are product-critical.** Submit/newline/history/paste/autocomplete behavior must be designed and tested.
4. **Focus and keybindings can easily fragment.** Without a central command/mode model, dialogs, composer, transcript navigation, and global shortcuts will conflict.
5. **Reconnect/replay correctness is hard.** Duplicate events, stale runtime generations, daemon restart, and partial replay must be handled explicitly.
6. **Frontend/runtime ownership boundaries can drift.** The client must not become a shadow runtime owner.
7. **Extension UI trust boundary is easy to over-broaden.** OpenCode-style runtime Solid plugins are too powerful for daemon service UI.
8. **Attention can become noisy or lossy.** The daemon needs durable attention state; clients need clear projection and dismissal semantics.
9. **Terminal lifecycle is global state.** Alternate screen, split screen, mouse, paste, cursor, and notifications need cleanup tests.
10. **Tooling/runtime compatibility is unresolved.** OpenTUI/Solid examples and tests lean on Bun; pi-extensions must validate its intended runtime/test toolchain before committing.

## Concrete spikes

1. **Minimal daemon-client OpenTUI app.** Fake daemon snapshot, event subscription, one runtime, transcript, composer, reconnect button/path.
2. **OpenTUI/Solid packaging spike.** Validate JSX import source, preload/runtime assumptions, test runner, and distribution inside pi-extensions.
3. **Textarea/composer spike.** Controlled content, submit/newline policy, history, paste, focus, disabled observer mode, and command-mode interaction.
4. **Large transcript spike.** Render realistic markdown/code/tool-call transcript sizes; measure render time, memory, scroll behavior, and resize behavior.
5. **High-rate delta batching spike.** Stream token/tool deltas at realistic and pathological rates; compare direct updates vs frame-batched reducers.
6. **Reconnect/replay spike.** Disconnect mid-stream, reconnect with overlapping replay, daemon restart with new generation, and stale command rejection.
7. **Keymap/mode/dialog spike.** Command palette, confirm/select modal, composer focus, transcript navigation, escape handling, and configurable command names.
8. **Brokered confirm/select round trip.** Daemon request lifecycle, routing to controller, queue when unattended, timeout/default action, cancellation, and duplicate event handling.
9. **Attention policy spike.** Focus/blur, terminal notification, persistent queue, dismissal, severity, and source grouping.
10. **Trusted plugin vs brokered UI spike.** Prototype a local trusted slot and a declarative daemon request to verify the boundary is clear in code and docs.
11. **Renderer lifecycle smoke.** Start/exit, crash/cleanup, resize, mouse/paste mode cleanup, and terminal restoration.

## Suggested updates to `06`, `07`, `09`, and `review-log.md`

### `06-opentui-solid-workbench.md`

Add explicit decisions:

- The OpenTUI/Solid app is a reconnectable daemon client only; the daemon owns runtime lifecycle.
- Frontend sends typed input intents: `prompt`, `steer`, `follow-up`, `abort-takeover`.
- Use provider stack: daemon transport, normalized store, event ingestion/batching, keymap/mode provider, dialog provider, attention provider, theme/config provider.
- Define the v0 component vocabulary listed above.
- Require a central command/keymap model with modes/layers.
- Document renderer lifecycle: startup, alternate/split screen choice, resize, focus/blur, paste/mouse, notification policy, cleanup.
- Mark transcript scale, high-rate streaming, and composer behavior as blocking spikes.

### `07-extension-ui-broker-and-attention.md`

Strengthen the trust-boundary language:

- Brokered extension UI is declarative and schema-validated, not arbitrary Solid/OpenTUI code.
- v0.5 request types are `notify`, `status`, `confirm`, and `select`; `input`/`editor` are later.
- Each request needs id, source, scope, priority, routing policy, timeout/default, persistence, cancellation/update semantics, and capability requirements.
- Separate trusted local workbench plugins/slots from daemon-brokered UI requests.
- Persist attention in the daemon and project it to clients.
- Define controller vs observer routing and unattended defaults.
- Add explicit unsupported-`ctx.ui.custom()` diagnostics.

### `09-testing-and-spikes.md`

Expand the test strategy:

- Pure reducer/protocol tests for snapshots, events, replay, leases, generation fencing, and extension request lifecycle.
- OpenTUI `testRender` fake-daemon tests for app shell, transcript, composer, dialogs, attention, reconnect, and brokered UI.
- Mock keyboard/paste/mouse/resize/focus tests.
- High-rate streaming and large transcript performance tests with stated thresholds.
- Minimal real-renderer smoke tests for terminal lifecycle.
- Add packaging/runtime compatibility as an early OpenTUI/Solid spike.

### `review-log.md`

Add a follow-up review note for OpenTUI/OpenCode UI architecture:

- Do not port current Pi overlays mechanically.
- Treat OpenCode as architecture prior art, not a product blueprint.
- Design an OpenTUI-native component system before implementation hardens.
- Keep daemon/client ownership boundaries explicit.
- Keep brokered extension UI constrained and declarative.
- Resolve transcript performance, composer semantics, focus/keymap model, and reconnect/replay before freezing the UI RFC.
