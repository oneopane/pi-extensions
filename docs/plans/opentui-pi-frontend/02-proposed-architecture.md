# 02 — Proposed architecture

## Architectural thesis

The OpenTUI frontend should be a Pi run mode / host that embeds Pi's SDK runtime in-process and implements the same extension UI contract as native interactive mode with OpenTUI renderables.

The core boundary is:

```text
Pi SDK/runtime/session/events/extensions   <-- stable Pi contract
              │
              │ bindExtensions({ uiContext, commandContextActions, ... })
              ▼
OpenTuiExtensionUIContext                  <-- compatibility adapter
              │
              ▼
OpenTUI app shell/renderable tree           <-- frontend implementation
```

This preserves Pi extension API compatibility while allowing the frontend to render with OpenTUI primitives.

## Recommended MVP shape

Recommended first implementation location:

```text
packages/opentui-pi-frontend/
```

Recommended MVP mode:

- OpenTUI core renderables, not React/Solid.
- `screenMode: "alternate-screen"`.
- One `AgentSessionRuntime` per frontend instance.
- Event-driven timeline rendering from `AgentSession.subscribe()`.
- OpenTUI-backed `ExtensionUIContext` rebound after every runtime session replacement.
- Compatibility wrapper for Pi TUI components developed behind a feature flag, then enabled for `setWidget`/tool/message renderers before `ctx.ui.custom()` GA.

Why this path:

- It does not require upstream Pi source changes before proving feasibility.
- It can depend on the published Pi SDK package and OpenTUI core.
- It can be reviewed atomically in this repo.
- It keeps the option open to upstream later as a new Pi mode.

## Component diagram

```mermaid
graph TD
  CLI[opentui-pi CLI entry] --> RuntimeFactory[createAgentSessionRuntime factory]
  RuntimeFactory --> Runtime[AgentSessionRuntime]
  Runtime --> Session[AgentSession]
  Session --> Events[AgentSession.subscribe events]
  Session --> Bind[session.bindExtensions]

  App[OpenTuiPiApp] --> Renderer[OpenTUI CliRenderer]
  Renderer --> Shell[OpenTUI shell layout]
  Shell --> Timeline[ScrollBox timeline]
  Shell --> Editor[Textarea prompt editor]
  Shell --> Status[footer/status/widgets]
  Shell --> Overlays[dialog/custom overlays]

  App --> UIContext[OpenTuiExtensionUIContext]
  Bind --> UIContext
  UIContext --> Dialogs[DialogController]
  UIContext --> Widgets[WidgetRegistry]
  UIContext --> Autocomplete[AutocompleteHost]
  UIContext --> Compat[PiTuiComponentRenderable]
  UIContext --> ThemeBridge[PiTheme/OpenTUI style bridge]

  Events --> Timeline
  Editor --> SessionPrompt[session.prompt / steer / followUp]
```

## Runtime and session lifecycle

### Startup

1. Parse CLI/options for cwd, agent dir, session target, model flags, tool settings, initial prompt/images, and frontend options.
2. Build a `CreateAgentSessionRuntimeFactory` using Pi SDK helpers:
   - `createAgentSessionServices({ cwd })`
   - `createAgentSessionFromServices({ services, sessionManager, sessionStartEvent })`
3. Create `AgentSessionRuntime` with `createAgentSessionRuntime(createRuntime, { cwd, agentDir, sessionManager })`.
4. Create OpenTUI `CliRenderer` with `screenMode: "alternate-screen"`.
5. Build the OpenTUI shell tree.
6. Bind extensions for the current `runtime.session` with a fresh `OpenTuiExtensionUIContext` and command context actions.
7. Subscribe to `runtime.session` events.
8. Render initial session state and focus the editor.

### Session replacement and reload

Session replacement is a primary footgun. The frontend must centralize it.

Required lifecycle hooks:

- Before invalidating an old session:
  - dismiss extension dialogs/overlays;
  - dispose extension-provided widgets/footer/header/custom components;
  - unregister raw terminal input listeners;
  - clear autocomplete wrappers;
  - restore default editor if a custom editor is active;
  - stop working indicators owned by extensions.
- After applying a new session:
  - unsubscribe from old session events;
  - apply settings to shell/editor;
  - construct a new `OpenTuiExtensionUIContext` bound to current shell state;
  - call `runtime.session.bindExtensions(...)`;
  - resubscribe to session events;
  - render current session messages;
  - refresh command/autocomplete providers;
  - update title/footer.

Pseudocode shape:

```ts
runtime.setBeforeSessionInvalidate(() => {
  app.extensionHost.resetExtensionUI();
});

runtime.setRebindSession(async () => {
  app.detachSessionSubscription();
  app.applyRuntimeSettings(runtime.session);
  await app.bindCurrentSessionExtensions();
  app.attachSessionSubscription(runtime.session);
  app.renderCurrentSessionState();
});
```

### Binding contract

The OpenTUI frontend should call:

```ts
await session.bindExtensions({
  uiContext: openTuiExtensionUIContext,
  commandContextActions: {
    waitForIdle: () => session.agent.waitForIdle(),
    newSession: (options) => runtime.newSession(options),
    fork: async (entryId, options) => normalizeForkResult(await runtime.fork(entryId, options)),
    navigateTree: async (targetId, options) => normalizeTreeResult(await session.navigateTree(targetId, options)),
    switchSession: (sessionPath, options) => runtime.switchSession(sessionPath, options),
    reload: async () => session.reload(),
  },
  abortHandler: () => app.restoreQueuedMessagesToEditor({ abort: true }),
  shutdownHandler: () => app.requestShutdown(),
  onError: (error) => app.showExtensionError(error),
});
```

The exact implementation can differ, but it must preserve:

- replacement-session contexts for `withSession` callbacks;
- stale context checks enforced by Pi;
- old-session teardown before new-session binding;
- user-facing error reporting for extension failures.

## OpenTUI shell layout

### Initial layout

Use a column layout rooted at `renderer.root`:

```text
Root Box (column, width 100%, height 100%)
├─ Header region                         optional compact startup/header
├─ Timeline ScrollBox                     flexGrow: 1, sticky bottom
│  └─ Message/tool renderables
├─ Pending/queue region                   steering/follow-up messages
├─ Working/status row                     loader, retry, compaction notices
├─ Above-editor extension widgets         bounded height
├─ Editor panel                           TextareaRenderable or wrapped editor
├─ Below-editor extension widgets         bounded height
└─ Footer/status bar                      built-in or extension replacement
```

Recommended OpenTUI primitives:

- `BoxRenderable` for regions, borders, status bars, modal frames.
- `ScrollBoxRenderable` for timeline; `stickyScroll: true`, `stickyStart: "bottom"`, `viewportCulling: true`.
- `TextareaRenderable` for default prompt editor.
- `InputRenderable`, `TextareaRenderable`, and `SelectRenderable` for dialogs.
- `MarkdownRenderable` for assistant messages and custom message fallback.
- `CodeRenderable` / `DiffRenderable` for tool output where structured details are available.
- `TextRenderable` with `StyledText` for styled one-line/multi-line labels.

### Alternate-screen first

Use OpenTUI `screenMode: "alternate-screen"` for MVP because:

- It matches full-screen interactive TUI expectations.
- It avoids scrollback synchronization complexity while implementing dialogs, overlays, focus, and tool expansion.
- It gives the frontend full control over layout and key routing.

### Split-footer later

`split-footer` is useful for scrollback-first output but should be optional after fidelity is proven. It changes the mental model from a controlled full-screen timeline to a split world of scrollback commits plus an interactive footer. That is attractive for long transcript logs, but harder for:

- live tool expansion/collapse;
- reflowing historical message components;
- custom renderers with focus;
- modal overlays anchored to a full shell;
- arbitrary `ctx.ui.custom()` components.

A later split-footer mode could commit stable assistant markdown blocks to scrollback via `createScrollbackSurface()` while keeping editor/status/widgets in the footer.

## Extension UI context mapping

| `ExtensionUIContext` method | MVP OpenTUI implementation | Notes |
|---|---|---|
| `select(title, options, opts?)` | Modal `BoxRenderable` + `SelectRenderable` | Resolve selected string; Esc/abort/timeout => `undefined`. |
| `confirm(title, message, opts?)` | `select` over Yes/No or two-button selector | Return boolean; timeout/abort/cancel => `false`. |
| `input(title, placeholder?, opts?)` | Modal `InputRenderable` | Enter resolves value; Esc/abort/timeout => `undefined`. |
| `editor(title, prefill?)` | Modal `TextareaRenderable` | Submit binding should match Pi keybindings where possible. |
| `notify(message, type?)` | Toast/status event row + optional desktop `renderer.triggerNotification()` | Error/warning styling; keep bounded notification history. |
| `onTerminalInput(handler)` | Register pre-key or raw input handler with renderer | Must return unsubscribe; handler can consume or transform. |
| `setStatus(key, text)` | Footer data provider map | Keyed statuses rendered deterministically. |
| `setWorkingMessage(message?)` | Working row label | Restore default when omitted. |
| `setWorkingVisible(visible)` | Show/hide working row | Preserve agent-state loaders. |
| `setWorkingIndicator(options?)` | Animated text/spinner renderable | Empty frames hide; custom frames need ANSI bridge or plain display. |
| `setHiddenThinkingLabel(label?)` | Assistant message renderer setting | Apply to existing and streaming thinking blocks. |
| `setWidget(key, string[], options?)` | Widget registry + `TextRenderable` children | Truncate/bound lines like native mode. |
| `setWidget(key, factory, options?)` | Invoke Pi factory and wrap returned component | Needs Pi `TUI` facade and `PiTuiComponentRenderable`. |
| `setFooter(factory?)` | Replace footer region | Factory output is Pi component wrapper; dispose previous. |
| `setHeader(factory?)` | Replace header region | Same as footer. |
| `setTitle(title)` | `renderer.setTerminalTitle(title)` | Restore default title on reset. |
| `custom(factory, options?)` | Overlay or editor-replacement wrapper | Tier 3; see compatibility wrapper. |
| `pasteToEditor(text)` | Default editor paste path; custom editor raw bracketed paste | Preserve Pi paste collapse semantics if implemented. |
| `setEditorText(text)` | Set default/custom editor value | Must work while custom editor active. |
| `getEditorText()` | Read default/custom editor value synchronously | For default `TextareaRenderable`, return `plainText`. |
| `addAutocompleteProvider(factory)` | Push wrapper and rebuild `AutocompleteHost` | Must delegate to built-in provider. |
| `setEditorComponent(factory?)` | Swap default editor for Pi `EditorComponent` wrapper | Tier 3; ensure submit/change/autocomplete wiring. |
| `getEditorComponent()` | Return active Pi editor factory | Required for extension composition. |
| `theme` | Pi theme object or bridge facade | Should preserve `theme.fg()`/`theme.bg()` ANSI string semantics for extensions. |
| `getAllThemes()` | Delegate to Pi resource loader/theme registry | Exact helper availability depends on package exports. |
| `getTheme(name)` | Delegate/load Pi theme | Must not switch theme. |
| `setTheme(themeOrName)` | Update Pi theme and OpenTUI palette bridge | Must invalidate all compatibility components. |
| `getToolsExpanded()` | Shell tool expansion state | Synchronous. |
| `setToolsExpanded(expanded)` | Update state and re-render tool/message components | Must affect existing expandable components. |

## Dialog controller design

Create a single dialog controller responsible for modal stacking and focus:

```text
DialogController
├─ openSelect(request): Promise<string | undefined>
├─ openConfirm(request): Promise<boolean>
├─ openInput(request): Promise<string | undefined>
├─ openEditor(request): Promise<string | undefined>
├─ closeActive(reason)
└─ resetAll()
```

Dialog requirements:

- Preserve previous focus and restore it on close.
- Support one active dialog at a time for MVP; queue or reject nested dialogs with a visible error if needed.
- Honor `AbortSignal`.
- Implement timeout countdown display if `opts.timeout` is provided.
- Resolve defaults exactly like Pi docs:
  - `select` => `undefined`
  - `confirm` => `false`
  - `input` => `undefined`
- Clean up listeners/timers on close.

## Pi TUI component compatibility wrapper

### Goal

Host existing `@earendil-works/pi-tui` components returned by:

- `ctx.ui.custom()` factories;
- widget/footer/header factories;
- tool `renderCall` / `renderResult` functions;
- `pi.registerMessageRenderer()` functions;
- custom editor factories.

### Proposed classes

```text
PiTuiFacade
  minimal object passed to extension factories where a Pi TUI instance is expected

PiTuiComponentRenderable extends OpenTUI Renderable
  owns one Pi Component
  converts render(width): string[] output into OpenTUI drawing
  forwards key/paste/release input
  bridges invalidate/dispose

AnsiStyledTextBridge
  parse Pi ANSI strings into OpenTUI StyledText chunks

PiCursorBridge
  detects Pi CURSOR_MARKER and maps it to OpenTUI cursor positioning
```

### Rendering strategy

The wrapper should start simple and become more capable:

1. Call `component.render(width)` during render/update.
2. Clamp/truncate lines to wrapper width using ANSI-aware visible width logic.
3. Convert lines to a single `StyledText` with newline chunks, or manage one `TextRenderable` child per line.
4. Draw using OpenTUI text buffer/renderable APIs.
5. Cache by `(component identity, width, invalidationGeneration)` to avoid excessive conversion.
6. On `component.invalidate()`, clear cache and call `requestRender()`.

Implementation options:

- **Option A: compose `TextRenderable`.** Easier to implement; update `content` to `StyledText` when component output changes. Good for most static/custom renderer components.
- **Option B: extend `TextBufferRenderable`.** Better control over measurement, scroll height, selection, and wrapping. More work.
- **Option C: extend `Renderable` and draw lines directly to `OptimizedBuffer`.** Maximum control over cursor and ANSI segments, but most implementation risk.

Recommendation: start with Option A, but design `AnsiStyledTextBridge` independent of the wrapper so Option B/C can replace internals later.

### Key and paste forwarding

- For ordinary keypresses, forward `KeyEvent.raw` when present; otherwise `KeyEvent.sequence`.
- If OpenTUI emits structured key names without a useful raw sequence, synthesize the closest Pi-compatible sequence for arrows, enter, escape, tab, backspace, delete, home/end, page keys, and common modifiers.
- For paste, decode `PasteEvent.bytes` and forward bracketed paste: `\x1b[200~${text}\x1b[201~`.
- If `component.wantsKeyRelease` is true, subscribe to `renderer.keyInput` `keyrelease` while the wrapper is focused and forward release raw data.
- If a component consumes a key, call `preventDefault()`/`stopPropagation()` where appropriate.

### Cursor marker handling

Pi TUI uses `CURSOR_MARKER` from `@earendil-works/pi-tui`; OpenTUI has its own cursor APIs and internal marker behavior. The wrapper should:

1. Scan rendered lines for Pi `CURSOR_MARKER`.
2. Remove the marker before styled text conversion.
3. Compute visible row/column in component-local coordinates.
4. When focused, set the OpenTUI hardware cursor position through renderer APIs or an OpenTUI-compatible cursor marker strategy.
5. Add tests for IME/cursor placement once OpenTUI exposes a stable public path.

If cursor bridging is not reliable in MVP, document custom input/editor compatibility as partial and keep default OpenTUI editor as the supported editor.

### Pi `TUI` facade

Some extension factories expect a `TUI` instance. A minimal facade should provide only behavior needed by documented extension patterns:

- dimensions (`width`, `height`) if available in native TUI;
- `requestRender()`;
- `setFocus(component)` mapped to wrapper focus;
- overlay methods mapped to Dialog/Overlay controller where practical;
- terminal title through OpenTUI renderer;
- any required no-op methods with diagnostics.

Do not pretend to be the full native TUI if behavior is missing. Unsupported methods should fail visibly during development and degrade gracefully in production.

## ANSI-to-OpenTUI `StyledText` bridge

### Why needed

Pi themes and components produce ANSI-styled strings. OpenTUI `TextRenderable` supports `string | StyledText`, but reviewed docs/source do not provide automatic ANSI parsing for arbitrary content strings.

### MVP supported ANSI features

- SGR reset (`0`) and selective resets (`22`, `23`, `24`, `27`, `29`, `39`, `49`).
- Bold, dim, italic, underline, strikethrough, reverse.
- 16-color foreground/background.
- 256-color foreground/background.
- 24-bit RGB foreground/background.
- OSC 8 hyperlinks where feasible, mapping to `StyledText` chunk `link`.
- Strip unsupported control sequences safely.

### Required behavior

- Preserve visible text exactly.
- Do not carry style across Pi component lines unless ANSI explicitly does so in the same logical line; native Pi TUI appends resets per line, so the bridge should be conservative.
- Preserve full-width/grapheme visible width expectations when truncating/wrapping.
- Never pass terminal control sequences through to OpenTUI renderables as visible content.

## Timeline/message rendering strategy

### Core message rendering

Use OpenTUI-native renderables for built-in session content:

- User messages: boxed text/markdown with user color tokens.
- Assistant text: streaming `MarkdownRenderable` while message is live; finalize when `message_end` arrives.
- Assistant thinking: collapsible region; honor hidden-thinking label and global expand/collapse state.
- Tool calls/results: a `ToolExecutionRenderable` keyed by `toolCallId`; update from `tool_execution_start`, `tool_execution_update`, and `tool_execution_end`.
- Bash execution messages: code/text block with command, output, exit code, truncation notes.
- Compaction/retry/status messages: compact OpenTUI status rows.
- Custom messages: default markdown box plus optional registered renderer through compatibility wrapper.

### Custom tool/message renderers

There are two compatible paths:

1. Native OpenTUI renderer implementations for known built-in tools.
2. Pi TUI compatibility wrapping for extension-provided renderers and for built-in Pi renderers when reuse is simpler.

Recommendation:

- Implement generic native fallback first so all sessions are readable.
- Add wrapper-backed custom renderer support as a separate atomic step.
- For built-in tools with rich output (`read`, `edit`, `write`, `bash`, `grep`), progressively replace fallback with OpenTUI-native `CodeRenderable`/`DiffRenderable` renderers.

Failure behavior:

- If a custom renderer throws, show fallback output and add a non-blocking extension-renderer warning.
- If a wrapped component fails conversion, show plain ANSI-stripped text and record diagnostics.

## Autocomplete strategy

Pi autocomplete providers use the `@earendil-works/pi-tui` `AutocompleteProvider` interface:

```ts
getSuggestions(lines, cursorLine, cursorCol, { signal, force? })
applyCompletion(lines, cursorLine, cursorCol, item, prefix)
shouldTriggerFileCompletion?(lines, cursorLine, cursorCol)
```

OpenTUI `TextareaRenderable` exposes editing APIs but does not provide Pi's native autocomplete host as-is. The frontend should implement its own `AutocompleteHost`:

1. Build the base provider from slash commands, prompt templates, skills, and file completion, matching native `CombinedAutocompleteProvider` behavior if possible.
2. Maintain a list of extension wrapper factories from `ctx.ui.addAutocompleteProvider()`.
3. Compose providers in registration order.
4. On trigger keys (`tab`, `/`, `@`, forced keybinding), call `getSuggestions()` with an abort controller.
5. Render suggestions in an overlay/list anchored near the editor using `SelectRenderable` or a custom list renderable.
6. On selection, call `applyCompletion()` and update `TextareaRenderable` lines/cursor.
7. Cancel stale suggestion promises on editor changes, blur, submit, or session replacement.

MVP can support forced Tab completion first, then automatic slash/path triggering.

## Editor strategy

### Default editor

Use `TextareaRenderable` as the default prompt editor.

Responsibilities:

- Multi-line prompt editing.
- Submit handling (`Enter` or configured keybinding).
- Newline handling (`Shift+Enter` or configured keybinding).
- Escape/abort semantics.
- Follow-up/steer queue keybindings.
- Image attachment/paste hooks if supported later.
- Autocomplete integration.

### Custom editor compatibility

`ctx.ui.setEditorComponent(factory)` is harder because the factory returns a Pi TUI `EditorComponent`, not an OpenTUI editor. Use the Pi component wrapper with editor-specific wiring:

- Create the Pi editor with `(piTuiFacade, piEditorTheme, keybindings)`.
- Set `onSubmit` to frontend prompt submission.
- Set `onChange` to update editor state/status.
- Preserve text across swaps.
- Call `setAutocompleteProvider()` if present.
- Delegate `getEditorText()` to `getExpandedText?.() ?? getText()`.
- Forward `setEditorText()` to `setText()`.
- Forward `pasteToEditor()` as bracketed paste through `handleInput()`.

Stage this after default editor and basic extension UI tests pass.

## Theme strategy

Pi extensions expect the Pi `Theme` object and its methods to return ANSI-styled strings. OpenTUI renderables expect color inputs/`RGBA`/`StyledText` chunks.

Use two layers:

1. **Pi theme passthrough** for extension APIs. `ctx.ui.theme`, renderer callbacks, and Pi TUI component factories should receive a real Pi theme object or a fully compatible facade so existing code continues to produce ANSI strings.
2. **OpenTUI palette bridge** for native frontend renderables. Convert Pi theme tokens to OpenTUI color inputs/RGBA where possible.

Theme changes should:

- update the active Pi theme;
- update OpenTUI-native palette/state;
- invalidate all OpenTUI-native message/tool renderables;
- invalidate all `PiTuiComponentRenderable` wrappers so cached ANSI-to-StyledText output is rebuilt;
- persist settings only if matching Pi behavior is intended.

## Error handling and diagnostics

Classes of errors and expected behavior:

| Error | Behavior |
|---|---|
| Extension event error | Report through `onError`, render warning row, continue. |
| Extension UI adapter error | Resolve dialog with safe default if needed; show diagnostic. |
| Custom renderer error | Show fallback renderer and diagnostic. |
| Pi component render error | Show fallback text/warning; do not crash shell. |
| Runtime replacement failure | Keep old session if Pi runtime does; show fatal or recoverable error matching SDK behavior. |
| Stale context use | Let Pi throw stale-context errors; display extension error. |
| OpenTUI renderer fatal error | Destroy renderer, restore terminal, exit non-zero. |

Diagnostics should be visible in the footer/status area and optionally written to a debug log. Avoid `console.log` while OpenTUI is active unless routed through OpenTUI's console/debug overlay or a controlled logger.

## Alternatives considered

### Alternative A: primary RPC frontend

Rejected for this goal. RPC supports simple dialogs/status/widgets, but no-ops or degrades the rich TUI APIs required for full extension compatibility.

### Alternative B: only OpenTUI-native extension API

Rejected for MVP. It would be cleaner technically but would not support existing Pi extensions using `ctx.ui`, custom renderers, and Pi TUI components.

### Alternative C: embed native Pi TUI inside OpenTUI as ANSI output

Rejected as the primary path. It would fight both layout systems, lose structured focus/overlay control, and make OpenTUI primitives less useful. The correct bridge is at the component/renderable boundary.

### Alternative D: React/Solid OpenTUI binding

Deferred. Framework bindings may help larger UI composition later, but direct core renderables reduce moving parts and keep compatibility wrappers closer to OpenTUI's base classes.

### Alternative E: `split-footer` MVP

Deferred. It is promising for scrollback-heavy workflows, but full-screen `alternate-screen` is better for extension UI fidelity and modal/custom component compatibility.

## Acceptance criteria by architecture area

### Runtime/session

- Uses `createAgentSessionRuntime()` or equivalent SDK runtime factory.
- Rebinds extensions and event subscriptions after every runtime replacement.
- Tears down extension UI synchronously before old session invalidation.

### Extension UI

- Implements Tier 1 methods fully.
- Tier 2/3 methods either work or produce documented, visible compatibility diagnostics.
- Existing simple extensions require no changes.

### Rendering

- Timeline updates streaming messages and tools incrementally.
- Tool expansion state is global and synchronous through `ctx.ui.getToolsExpanded()`.
- Custom message/tool renderer failures never crash the frontend.

### Compatibility

- Pi TUI wrapper displays ANSI-styled component output with basic styles preserved.
- Raw keypress and paste forwarding works for representative Pi components.
- Cursor marker support is tested or explicitly marked partial.

### Tests

- OpenTUI test renderer covers dialogs/widgets/editor text/status.
- In-memory Pi sessions cover extension lifecycle and session replacement.
- ANSI bridge has unit tests for SGR, 256-color, truecolor, resets, hyperlinks, and malformed sequences.
