# 01 — Context and existing system

## Scope and constraints

This RFC designs an OpenTUI-based frontend for Pi that is as close as practical to Pi's native TUI extension experience. It is design-only; no implementation code is part of this package.

Hard constraints:

- Do not use Pi RPC mode as the primary full-compatibility path.
- Use Pi SDK/runtime in-process so extension code can receive real objects, callbacks, component factories, themes, keybindings, and session-bound command contexts.
- Bind `ExtensionUIContext` through existing Pi lifecycle points instead of inventing a parallel extension API.
- Do not modify non-documentation files in this session.

## Confirmed repository context

Fact:

- Repo root is `/Users/oneopane/Documents/code/pi-extensions`.
- The repository is a Bun/TypeScript monorepo for Pi extensions/support packages. Root `AGENTS.md` says the root `package.json` is also the Pi package manifest and lists loaded extensions under `packages/improvement-kit`, `packages/pam`, `packages/prompt-workbench`, and `packages/hunkdiff`.
- `docs/plans/` exists and is used for RFC packages. Existing plan packages use a multi-file design layout with `README.md`, context, architecture, implementation plan, testing/risks, evidence, open questions, and decision log.

Assumption:

- The first implementation can live in this repo as a new package unless maintainers choose upstream Pi or a separate repo. This RFC keeps location options open but recommends a standalone package for reviewability.

## Pi SDK embedding model

Fact:

- Pi's SDK exposes `createAgentSession()` for a single `AgentSession` and `createAgentSessionRuntime()` for frontends that need session replacement flows.
- `AgentSessionRuntime` owns active session replacement for `newSession()`, `switchSession()`, `fork()`, clone flows, and `importFromJsonl()`.
- SDK docs explicitly warn that after runtime replacement:
  - `runtime.session` changes.
  - event subscriptions are session-specific and must be recreated.
  - extensions must be rebound with `runtime.session.bindExtensions(...)`.

Important files/symbols:

- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`
  - `createAgentSession()`
  - `createAgentSessionRuntime()`
  - `AgentSessionRuntime`
  - runtime replacement notes
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/agent-session-runtime.d.ts`
  - `AgentSessionRuntime.setRebindSession()`
  - `AgentSessionRuntime.setBeforeSessionInvalidate()`
  - `AgentSessionRuntime.newSession()`
  - `AgentSessionRuntime.switchSession()`
  - `AgentSessionRuntime.fork()`
  - `createAgentSessionRuntime()`

Design implication:

- The OpenTUI frontend should be structured like Pi interactive/RPC modes: create an `AgentSessionRuntime`, subscribe to `runtime.session`, and install `runtimeHost.setRebindSession(...)` plus `setBeforeSessionInvalidate(...)` hooks if using runtime replacement APIs.

## Pi extension UI contract

Fact:

- Extensions access UI through `ctx.ui`, whose type is `ExtensionUIContext`.
- The exact installed TypeScript contract is in `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts`.
- `AgentSession.bindExtensions()` accepts `ExtensionBindings` with `uiContext`, `commandContextActions`, `abortHandler`, `shutdownHandler`, and `onError`.

Relevant `ExtensionUIContext` surface:

- Dialogs:
  - `select(title, options, opts?)`
  - `confirm(title, message, opts?)`
  - `input(title, placeholder?, opts?)`
  - `editor(title, prefill?)`
- Notifications/status/widgets:
  - `notify(message, type?)`
  - `setStatus(key, text | undefined)`
  - `setWidget(key, string[] | factory | undefined, options?)`
  - `setWorkingMessage(message?)`
  - `setWorkingVisible(visible)`
  - `setWorkingIndicator(options?)`
  - `setHiddenThinkingLabel(label?)`
- Shell/editor integration:
  - `setTitle(title)`
  - `setEditorText(text)`
  - `getEditorText()`
  - `pasteToEditor(text)`
  - `addAutocompleteProvider(factory)`
  - `setEditorComponent(factory | undefined)`
  - `getEditorComponent()`
- Custom components and chrome:
  - `custom(factory, options?)`
  - `setFooter(factory | undefined)`
  - `setHeader(factory | undefined)`
  - `onTerminalInput(handler)`
- Theme/tool state:
  - `theme`
  - `getAllThemes()`
  - `getTheme(name)`
  - `setTheme(themeOrName)`
  - `getToolsExpanded()`
  - `setToolsExpanded(expanded)`

Important supporting types:

- `ExtensionUIDialogOptions` with `signal?: AbortSignal` and `timeout?: number`.
- `ExtensionWidgetOptions` with `placement?: "aboveEditor" | "belowEditor"`.
- `WorkingIndicatorOptions` with `frames?: string[]` and `intervalMs?: number`.
- `AutocompleteProviderFactory` wraps an existing `AutocompleteProvider`.
- `EditorFactory` creates a Pi TUI `EditorComponent` from `(tui, theme, keybindings)`.

Design implication:

- A high-fidelity OpenTUI frontend must implement nearly the full `ExtensionUIContext`, not just simple dialogs.
- Compatibility is not purely visual. The adapter must preserve synchronous methods (`getEditorText`, `getToolsExpanded`), callback lifecycles, abort/timeout semantics, and stale-session boundaries.

## Extension runner behavior and UI availability

Fact:

- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/runner.js` defines `noOpUIContext` with no-op/default implementations.
- `ExtensionRunner.setUIContext(uiContext)` uses the supplied UI context or falls back to `noOpUIContext`.
- `ExtensionRunner.hasUI()` returns whether the current context is not `noOpUIContext`.
- `AgentSession.bindExtensions()` stores supplied bindings, applies them to the current `ExtensionRunner`, emits `session_start`, then extends resources from `resources_discover` handlers.

Documentation discrepancy to account for:

- `docs/extensions.md` says `ctx.hasUI` is `true` in RPC mode because RPC dialog/fire-and-forget methods are functional.
- The installed `types.d.ts` comment on `ExtensionContext.hasUI` says `false` in print/RPC mode.
- Source behavior resolves this: RPC mode binds a non-no-op UI context, and `ExtensionRunner.hasUI()` returns true whenever the context is not `noOpUIContext`.

Design implication:

- The OpenTUI frontend should always bind a real UI context when running interactively so extensions see `ctx.hasUI === true`.
- Tests should assert `ctx.hasUI` for an OpenTUI-bound extension.

## Native Pi interactive mode reference

Fact:

- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/interactive-mode.js` is the best available reference for full UI behavior.
- `InteractiveMode.bindCurrentSessionExtensions()` creates `const uiContext = this.createExtensionUIContext()` and calls `this.session.bindExtensions({ uiContext, abortHandler, commandContextActions, shutdownHandler, onError })`.
- The native mode calls `this.runtimeHost.setBeforeSessionInvalidate(() => this.resetExtensionUI())` and `this.runtimeHost.setRebindSession(async () => this.rebindCurrentSession())`.
- `InteractiveMode.createExtensionUIContext()` maps the extension contract to native `@earendil-works/pi-tui` components.

Native mapping examples:

- `select` → `showExtensionSelector()` using `ExtensionSelectorComponent`.
- `confirm` → `showExtensionSelector()` with `Yes`/`No`.
- `input` → `ExtensionInputComponent`.
- `editor` → `ExtensionEditorComponent`.
- `custom` → `showExtensionCustom()`, replacing editor or showing overlay.
- `setWidget` → string arrays converted to `Container`/`Text`, or component factory output inserted above/below editor.
- `setFooter`/`setHeader` → replace chrome components and dispose previous custom components.
- `addAutocompleteProvider` → pushes wrappers and rebuilds a `CombinedAutocompleteProvider`.
- `setEditorComponent` → swaps the editor and wires submit/change/autocomplete/keybinding handlers.

Native shell layout:

- `TUI(new ProcessTerminal(), ...)`
- `headerContainer`
- `chatContainer`
- `pendingMessagesContainer`
- `statusContainer`
- `widgetContainerAbove`
- `editorContainer`
- `widgetContainerBelow`
- `footer`

Design implication:

- The OpenTUI implementation should mirror native lifecycle ordering, but should not directly reuse native TUI containers. Instead, it should reproduce the same extension-visible behavior through OpenTUI renderables.

## RPC mode as contrast case

Fact:

- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/rpc.md` defines an extension UI sub-protocol with `extension_ui_request` and `extension_ui_response`.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/modes/rpc/rpc-mode.js` implements `createExtensionUIContext()` for RPC.
- RPC dialog methods emit JSON requests and await responses.
- RPC fire-and-forget methods emit JSON requests for `notify`, `setStatus`, `setWidget` string arrays, `setTitle`, and `set_editor_text`.
- RPC explicitly degrades/no-ops direct TUI access:
  - `custom()` returns `undefined`.
  - `setWorkingMessage()`, `setWorkingIndicator()`, `setFooter()`, `setHeader()`, `setEditorComponent()`, and `setToolsExpanded()` are no-ops.
  - `getEditorText()` returns `""`.
  - `getToolsExpanded()` returns `false`.
  - theme access returns empty/failed defaults.
  - component widget factories are ignored.

Design implication:

- RPC is a good checklist for minimum simple-extension compatibility, but it is not the architecture for full extension UI compatibility.
- If the OpenTUI frontend ever exposes an RPC bridge, it should be a secondary compatibility layer, not the main implementation.

## Pi TUI component contract to bridge

Fact:

- Existing custom Pi UI components implement the `@earendil-works/pi-tui` `Component` interface:
  - `render(width: number): string[]`
  - optional `handleInput(data: string): void`
  - optional `wantsKeyRelease?: boolean`
  - `invalidate(): void`
- Focusable components can emit `CURSOR_MARKER` from `@earendil-works/pi-tui` so native Pi TUI can position the hardware cursor.
- Pi TUI render output is ANSI-styled strings, and styles do not carry across lines unless reapplied.

Important files/symbols:

- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/tui.md`
  - `Component`
  - `Focusable`
  - `CURSOR_MARKER`
  - `OverlayOptions`
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-tui/dist/tui.d.ts`
  - `Component`
  - `Focusable`
  - `CURSOR_MARKER`
  - `TUI.showOverlay()`
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-tui/dist/editor-component.d.ts`
  - `EditorComponent`
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-tui/dist/autocomplete.d.ts`
  - `AutocompleteProvider`
  - `AutocompleteItem`
  - `AutocompleteSuggestions`

Design implication:

- Arbitrary `ctx.ui.custom()`/footer/header/widget/tool/message renderer compatibility requires an adapter that can host a Pi TUI `Component` inside an OpenTUI renderable.
- This is feasible but non-trivial because it must bridge line rendering, ANSI styles, focus, raw key input, paste, key release events, invalidation, disposal, and cursor markers.

## OpenTUI renderer and renderable model

Fact:

- OpenTUI is a native terminal UI core with TypeScript bindings.
- It is currently documented as Bun-exclusive with Node/Deno support in progress.
- A renderer is created with `createCliRenderer()`.
- `CliRenderer` supports `screenMode: "alternate-screen"`, `"main-screen"`, and `"split-footer"`.
- `alternate-screen` is the default full-screen TUI mode.
- `split-footer` reserves a footer region and can capture stdout/scrollback through `writeToScrollback()` and `createScrollbackSurface()`.
- OpenTUI renderables form a Yoga/flexbox tree.
- Focusable renderables receive `KeyEvent` and `PasteEvent` through OpenTUI's focus/key routing.

Important files/symbols:

- `/tmp/opentui/packages/web/src/content/docs/getting-started.mdx`
  - Bun-exclusive status, `createCliRenderer()` quick start.
- `/tmp/opentui/packages/web/src/content/docs/core-concepts/renderer.mdx`
  - `createCliRenderer()`
  - `screenMode`
  - `writeToScrollback()`
  - `createScrollbackSurface()`
  - `renderer.keyInput`
  - `renderer.setTerminalTitle()`
  - `renderer.triggerNotification()`
  - `renderer.destroy()`
- `/tmp/opentui/packages/web/src/content/docs/core-concepts/renderables.mdx`
  - renderable tree
  - focus management
  - `handleKeyPress`
  - mouse/keyboard event handling
- `/tmp/opentui/packages/web/src/content/docs/core-concepts/layout.mdx`
  - Yoga/flexbox layout and resize behavior.
- `/tmp/opentui/packages/core/src/Renderable.ts`
  - `BaseRenderable`
  - `Renderable`
  - `focus()` / `blur()`
  - `handleKeyPress?(key: KeyEvent)`
  - `handlePaste?(event: PasteEvent)`
  - `renderSelf(buffer, deltaTime)`

Design implication:

- The frontend should maintain a first-class OpenTUI renderable tree instead of trying to stream native Pi TUI ANSI output into a terminal.
- A compatibility wrapper should likely extend `Renderable` or compose `TextRenderable`/`TextBufferRenderable` rather than shelling out to Pi's native TUI.

## OpenTUI primitives relevant to Pi

Fact:

- Dialogs can be built from `BoxRenderable`, `SelectRenderable`, `InputRenderable`, and `TextareaRenderable`.
- Chat/timeline can use `ScrollBoxRenderable` with `stickyScroll: true`, `stickyStart: "bottom"`, and viewport culling.
- Assistant content can use `MarkdownRenderable` with streaming mode.
- Tool output can use `CodeRenderable` and `DiffRenderable` where structured details are available.
- OpenTUI `TextRenderable` accepts plain strings or `StyledText`.
- OpenTUI `StyledText` provides style chunks via `t`, `fg`, `bg`, `bold`, `italic`, `underline`, `strikethrough`, `dim`, `reverse`, and `link`.
- OpenTUI docs/source reviewed did not show automatic parsing of ANSI SGR strings into `StyledText` for `TextRenderable` content.

Important files/symbols:

- `/tmp/opentui/packages/web/src/content/docs/components/input.mdx` — `InputRenderable`, `InputRenderableEvents`, `value`.
- `/tmp/opentui/packages/web/src/content/docs/components/textarea.mdx` — `TextareaRenderable`, `plainText`, `initialValue`, `onSubmit`, `keyBindings`, editing APIs, `EditorTraits`.
- `/tmp/opentui/packages/web/src/content/docs/components/select.mdx` — `SelectRenderable`, `SelectRenderableEvents.ITEM_SELECTED`.
- `/tmp/opentui/packages/web/src/content/docs/components/scrollbox.mdx` — `ScrollBoxRenderable`, sticky scroll, viewport culling, scroll APIs.
- `/tmp/opentui/packages/web/src/content/docs/components/markdown.mdx` — `MarkdownRenderable`, `streaming`, top-level block mode.
- `/tmp/opentui/packages/web/src/content/docs/components/diff.mdx` — `DiffRenderable`, unified/split view.
- `/tmp/opentui/packages/web/src/content/docs/components/text.mdx` — `TextRenderable`, `StyledText` content.
- `/tmp/opentui/packages/core/src/lib/styled-text.ts` — `StyledText`, `t`, `fg`, `bg`, style helpers.
- `/tmp/opentui/packages/core/src/renderables/Text.ts` — `TextRenderable.content: StyledText | string`.
- `/tmp/opentui/packages/core/src/renderables/TextBufferRenderable.ts` — measurement/wrapping, `plainText`, `scrollHeight`, `renderSelf()`.

Design implication:

- The frontend should use OpenTUI-native renderables for its own shell and common Pi messages/tools.
- It needs an explicit ANSI parser/bridge for Pi TUI compatibility output.

## OpenTUI keyboard model relevant to compatibility

Fact:

- `KeyEvent` exposes `name`, `sequence`, `raw`, modifier booleans, source (`raw` or `kitty`), and `eventType`.
- `PasteEvent` carries raw bytes and optional metadata.
- Focused renderables can implement `handleKeyPress` and `handlePaste`.
- `InternalKeyHandler` supports `keypress`, `keyrelease`, and `paste`; renderable focus handling in `Renderable.focus()` installs handlers for `keypress` and `paste`.

Important files/symbols:

- `/tmp/opentui/packages/web/src/content/docs/core-concepts/keyboard.mdx` — `KeyEvent.raw`, paste events, Kitty protocol.
- `/tmp/opentui/packages/core/src/lib/KeyHandler.ts` — `KeyEvent`, `PasteEvent`, `preventDefault()`, `stopPropagation()`, `InternalKeyHandler`.
- `/tmp/opentui/packages/core/src/Renderable.ts` — focused renderable key/paste routing.

Design implication:

- A Pi TUI compatibility wrapper can forward `KeyEvent.raw` to `Component.handleInput(data)` for most keypresses.
- Key release support needs explicit handling beyond ordinary `Renderable.handleKeyPress`, because Pi components may declare `wantsKeyRelease`.
- Paste compatibility should convert `PasteEvent.bytes` to bracketed paste sequences when forwarding to Pi components or editors that expect raw terminal data.

## OpenTUI plugin slots as future extension surface

Fact:

- OpenTUI has a plugin-slot registry model with host-defined named slots.
- Core slots support `createCoreSlotRegistry`, `registerCorePlugin`, and `SlotRenderable` using `BaseRenderable` nodes.
- Slot modes include `append`, `replace`, and `single_winner`.
- Plugin errors are observable through registry error events and buffers.

Important files/symbols:

- `/tmp/opentui/packages/web/src/content/docs/plugins/slots.mdx` — shared slot registry concepts.
- `/tmp/opentui/packages/web/src/content/docs/plugins/core.mdx` — `createCoreSlotRegistry`, `registerCorePlugin`, `SlotRenderable`, managed slot contributions.

Design implication:

- OpenTUI slots can be a progressive enhancement for OpenTUI-native plugins, but should not replace Pi's existing extension API in the MVP.

## Testing facilities

Fact:

- OpenTUI exposes `createTestRenderer()` in `@opentui/core/testing`.
- Test utilities support mock keyboard, mock mouse, frame capture, resizing, terminal capabilities, and `TestRecorder`.
- This repo's root `AGENTS.md` says to prefer narrow deterministic tests and dummy models over real models.

Important files/symbols:

- `/tmp/opentui/packages/core/src/testing/README.md`
  - `createTestRenderer()`
  - `mockInput`
  - `mockMouse`
  - `captureCharFrame()`
  - `resize()`
  - `TestRecorder`
- `/Users/oneopane/Documents/code/pi-extensions/AGENTS.md`
  - deterministic tests and dummy-model preference.

Design implication:

- The implementation should include test-renderer coverage for UI behavior and deterministic Pi session tests using in-memory sessions and a dummy/deterministic model where needed.
