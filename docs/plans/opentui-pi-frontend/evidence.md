# Evidence

Concise evidence map for the OpenTUI Pi frontend design.

## Repository guidance

- Path: `/Users/oneopane/Documents/code/pi-extensions/AGENTS.md`
- Evidence:
  - Root is a Bun/TypeScript monorepo for Pi extensions/support packages.
  - Standard commands: `bun run typecheck`, `bun run test`.
  - Testing policy: prefer narrow deterministic tests and dummy model over real models.
  - Final responses should summarize changed files, validation, skipped tests, and risks.

## Pi SDK embedding

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`
- Symbols/sections:
  - `createAgentSession()`
  - `AgentSession`
  - `createAgentSessionRuntime()`
  - `AgentSessionRuntime`
  - Run modes: `InteractiveMode`, `runPrintMode`, `runRpcMode`
- Evidence:
  - SDK is intended to embed Pi in custom UIs.
  - `createAgentSessionRuntime()` is the layer for replacing active sessions.
  - Runtime replacement requires re-subscribing to events and rebinding extensions with `runtime.session.bindExtensions(...)`.

## Agent session binding surface

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/agent-session.d.ts`
- Symbols:
  - `ExtensionBindings`
  - `AgentSession.bindExtensions(bindings: ExtensionBindings): Promise<void>`
- Evidence:
  - `ExtensionBindings` accepts `uiContext?: ExtensionUIContext`, `commandContextActions?: ExtensionCommandContextActions`, `abortHandler`, `shutdownHandler`, and `onError`.

## Runtime replacement hooks

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/agent-session-runtime.d.ts`
- Symbols:
  - `AgentSessionRuntime.setRebindSession()`
  - `AgentSessionRuntime.setBeforeSessionInvalidate()`
  - `newSession()`
  - `switchSession()`
  - `fork()`
  - `importFromJsonl()`
- Evidence:
  - Runtime owns current `AgentSession` and cwd-bound services.
  - `setBeforeSessionInvalidate()` is intended for synchronous host-owned UI teardown before old extension context becomes stale.

## Extension UI contract

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts`
- Symbols:
  - `ExtensionUIContext`
  - `ExtensionUIDialogOptions`
  - `ExtensionWidgetOptions`
  - `WorkingIndicatorOptions`
  - `AutocompleteProviderFactory`
  - `EditorFactory`
  - `ExtensionContext`
  - `ExtensionCommandContext`
- Evidence:
  - `ExtensionUIContext` includes dialogs, notifications, terminal input listeners, status, working loader, widgets, footer/header, title, custom components, editor text, autocomplete, custom editor, theme, and tool expansion state.

## Extension runner no-op UI and `hasUI`

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/runner.js`
- Symbols:
  - `noOpUIContext`
  - `ExtensionRunner.setUIContext()`
  - `ExtensionRunner.getUIContext()`
  - `ExtensionRunner.hasUI()`
  - `ExtensionRunner.createContext()`
- Evidence:
  - Without a bound UI context, extension UI methods default to no-op/default values.
  - `hasUI()` is true when the runner's UI context is not `noOpUIContext`.
  - `createContext()` exposes `ctx.ui` and `ctx.hasUI` through guarded getters.

## Native interactive mode full UI implementation

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/interactive-mode.js`
- Symbols:
  - `InteractiveMode.bindCurrentSessionExtensions()`
  - `InteractiveMode.createExtensionUIContext()`
  - `showExtensionSelector()`
  - `showExtensionInput()`
  - `showExtensionEditor()`
  - `showExtensionCustom()`
  - `setExtensionWidget()`
  - `setExtensionFooter()`
  - `setExtensionHeader()`
  - `addExtensionTerminalInputListener()`
  - `setCustomEditorComponent()`
  - `resetExtensionUI()`
- Evidence:
  - Native mode binds extensions with a TUI-backed `uiContext`, command context actions, abort/shutdown handlers, and error handler.
  - Native mode resets extension UI before session invalidation and rebinds on session replacement.
  - Native `createExtensionUIContext()` maps the full UI contract to TUI operations.

## RPC mode limitations

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/rpc.md`
- Section: `Extension UI Protocol`
- Evidence:
  - RPC dialog methods emit `extension_ui_request` and block until `extension_ui_response`.
  - Fire-and-forget methods include `notify`, `setStatus`, `setWidget`, `setTitle`, and `set_editor_text`.
  - RPC does not support direct TUI access; `custom()` returns `undefined`; custom footer/header/editor, theme switching, tool expansion, and working indicator APIs are no-ops/degraded.

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/modes/rpc/rpc-mode.js`
- Symbol: local `createExtensionUIContext`
- Evidence:
  - Source implements the same limitations documented in `rpc.md`.
  - RPC still binds a non-no-op UI context and command context actions through `session.bindExtensions(...)`.

## Extension examples for simple UI

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/rpc-demo.ts`
- Evidence:
  - Exercises `select`, `confirm`, `input`, `editor`, `notify`, `setStatus`, `setWidget`, `setTitle`, and `setEditorText`.
  - Useful as a minimum simple-extension compatibility fixture.

## Pi TUI component contract

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/tui.md`
- Symbols/sections:
  - `Component`
  - `Focusable`
  - `CURSOR_MARKER`
  - `OverlayOptions`
  - custom component patterns
- Evidence:
  - Components implement `render(width): string[]`, optional `handleInput(data)`, optional `wantsKeyRelease`, and `invalidate()`.
  - Focusable components emit `CURSOR_MARKER` for hardware cursor placement.

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-tui/dist/tui.d.ts`
- Symbols:
  - `Component`
  - `Focusable`
  - `CURSOR_MARKER`
  - `TUI`
  - `OverlayOptions`
  - `OverlayHandle`
- Evidence:
  - Installed types match the docs and define overlay/focus contracts.

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-tui/dist/editor-component.d.ts`
- Symbol: `EditorComponent`
- Evidence:
  - Custom editors must implement `getText`, `setText`, `handleInput`, optional `onSubmit`, `onChange`, `getExpandedText`, `setAutocompleteProvider`, and appearance methods.

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-tui/dist/autocomplete.d.ts`
- Symbols:
  - `AutocompleteProvider`
  - `AutocompleteItem`
  - `AutocompleteSuggestions`
- Evidence:
  - Autocomplete providers expose `getSuggestions`, `applyCompletion`, and optional `shouldTriggerFileCompletion`.

## Tool/message custom renderer behavior

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/tool-execution.js`
- Symbols:
  - `ToolExecutionComponent.getCallRenderer()`
  - `ToolExecutionComponent.getResultRenderer()`
  - `ToolExecutionComponent.getRenderContext()`
  - `ToolExecutionComponent.updateDisplay()`
- Evidence:
  - Native mode invokes tool `renderCall`/`renderResult` and passes a context with `args`, `toolCallId`, `invalidate`, `lastComponent`, `state`, `cwd`, `executionStarted`, `argsComplete`, `isPartial`, `expanded`, `showImages`, and `isError`.
  - Renderer errors fall back to default rendering.

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/custom-message.js`
- Symbol: `CustomMessageComponent.rebuild()`
- Evidence:
  - Native mode tries a custom message renderer first and falls back to default markdown rendering if absent or throwing.

## Pi themes/keybindings

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/themes.md`
- Evidence:
  - Pi themes define required color tokens for core UI, backgrounds, markdown, diffs, syntax, thinking, and bash mode.
  - Color values support hex, 256-color, variables, and terminal default.

- Path: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/keybindings.md`
- Evidence:
  - Pi uses namespaced keybinding ids such as `tui.input.submit`, `tui.select.confirm`, `app.interrupt`, `app.tools.expand`, and `app.editor.external`.
  - Extension authors use the same ids in hints and injected keybindings managers.

## OpenTUI renderer and shell primitives

- Path: `/tmp/opentui/packages/web/src/content/docs/getting-started.mdx`
- Symbols:
  - `createCliRenderer`
  - `Text`
  - `Box`
- Evidence:
  - OpenTUI creates terminal UIs through `createCliRenderer()`.
  - Docs state OpenTUI is currently Bun-exclusive with Node/Deno support in progress.

- Path: `/tmp/opentui/packages/web/src/content/docs/core-concepts/renderer.mdx`
- Symbols:
  - `screenMode`
  - `alternate-screen`
  - `split-footer`
  - `writeToScrollback()`
  - `createScrollbackSurface()`
  - `renderer.keyInput`
  - `renderer.setTerminalTitle()`
  - `renderer.triggerNotification()`
  - `renderer.destroy()`
- Evidence:
  - `alternate-screen` is the default full-screen mode.
  - `split-footer` pins a renderer region below normal scrollback output and supports programmatic scrollback writes.
  - Renderer cleanup is explicit through `destroy()`.

- Path: `/tmp/opentui/packages/web/src/content/docs/core-concepts/renderables.mdx`
- Evidence:
  - OpenTUI renderables form a Yoga layout tree.
  - Focusable renderables receive keyboard events.
  - Mouse and keyboard events bubble/route through renderables.

- Path: `/tmp/opentui/packages/web/src/content/docs/core-concepts/layout.mdx`
- Evidence:
  - OpenTUI supports flexbox/Yoga sizing, flex direction, absolute positioning, margin, padding, and resize handling.

## OpenTUI components

- Path: `/tmp/opentui/packages/web/src/content/docs/components/input.mdx`
- Symbol: `InputRenderable`
- Evidence: single-line input supports value, focus, and enter/change events.

- Path: `/tmp/opentui/packages/web/src/content/docs/components/textarea.mdx`
- Symbol: `TextareaRenderable`
- Evidence: multiline editor supports `plainText`, `initialValue`, `onSubmit`, keybindings, cursor/selection/edit APIs, and `EditorTraits`.

- Path: `/tmp/opentui/packages/web/src/content/docs/components/select.mdx`
- Symbols: `SelectRenderable`, `SelectRenderableEvents.ITEM_SELECTED`
- Evidence: vertical list selection with keyboard navigation and selected item events.

- Path: `/tmp/opentui/packages/web/src/content/docs/components/scrollbox.mdx`
- Symbol: `ScrollBoxRenderable`
- Evidence: scrollable container supports sticky scroll, viewport culling, scroll methods, and internal viewport/content components.

- Path: `/tmp/opentui/packages/web/src/content/docs/components/markdown.mdx`
- Symbol: `MarkdownRenderable`
- Evidence: markdown renderer supports streaming mode, syntax highlighting, tables, and top-level block mode.

- Path: `/tmp/opentui/packages/web/src/content/docs/components/diff.mdx`
- Symbol: `DiffRenderable`
- Evidence: diff viewer supports unified/split view, line numbers, styling, and synchronized split scrolling.

- Path: `/tmp/opentui/packages/web/src/content/docs/components/text.mdx`
- Symbols: `TextRenderable`, `StyledText`
- Evidence: text content can be plain string or `StyledText`; styling is through attributes or `StyledText` helpers, not documented ANSI parsing.

## OpenTUI styled text and renderable internals

- Path: `/tmp/opentui/packages/core/src/lib/styled-text.ts`
- Symbols:
  - `StyledText`
  - `t`
  - `fg`
  - `bg`
  - `bold`
  - `italic`
  - `underline`
  - `strikethrough`
  - `dim`
  - `reverse`
  - `link`
- Evidence:
  - Styled text is chunk-based and can express colors, attributes, and links.

- Path: `/tmp/opentui/packages/core/src/renderables/Text.ts`
- Symbol: `TextRenderable`
- Evidence:
  - `TextOptions.content?: StyledText | string`.
  - Strings are converted with `stringToStyledText(content)`; no ANSI parsing is visible in this path.

- Path: `/tmp/opentui/packages/core/src/renderables/TextBufferRenderable.ts`
- Symbols:
  - `setupMeasureFunc()`
  - `scrollHeight`
  - `plainText`
  - `renderSelf()`
- Evidence:
  - Text buffer renderables manage wrapping/measurement/selection and draw through OpenTUI buffers.

- Path: `/tmp/opentui/packages/core/src/Renderable.ts`
- Symbols:
  - `BaseRenderable`
  - `Renderable`
  - `focus()`
  - `blur()`
  - `handleKeyPress?(key: KeyEvent)`
  - `handlePaste?(event: PasteEvent)`
  - `renderSelf(buffer, deltaTime)`
  - `destroy()`
- Evidence:
  - OpenTUI custom renderables can handle focus/key/paste and render through `renderSelf`.

## OpenTUI keyboard model

- Path: `/tmp/opentui/packages/web/src/content/docs/core-concepts/keyboard.mdx`
- Symbols:
  - `KeyEvent.raw`
  - `KeyEvent.name`
  - `PasteEvent`
  - Kitty keyboard protocol options
- Evidence:
  - `raw` is the exact terminal input sequence.
  - Paste events are emitted separately.

- Path: `/tmp/opentui/packages/core/src/lib/KeyHandler.ts`
- Symbols:
  - `KeyEvent`
  - `PasteEvent`
  - `preventDefault()`
  - `stopPropagation()`
  - `InternalKeyHandler`
- Evidence:
  - Key and paste events can be prevented/stopped.
  - Internal key handler supports `keypress`, `keyrelease`, and `paste`.

## OpenTUI plugin slots

- Path: `/tmp/opentui/packages/web/src/content/docs/plugins/slots.mdx`
- Symbols:
  - `createSlotRegistry`
  - `register`
  - `resolve`
  - slot modes `append`, `replace`, `single_winner`
- Evidence:
  - Slot registry provides host-defined extension points with plugin lifecycle/error handling.

- Path: `/tmp/opentui/packages/web/src/content/docs/plugins/core.mdx`
- Symbols:
  - `createCoreSlotRegistry`
  - `registerCorePlugin`
  - `SlotRenderable`
  - managed slot contributions
- Evidence:
  - Core slots can host `BaseRenderable` plugin contributions without a framework.

## OpenTUI tests

- Path: `/tmp/opentui/packages/core/src/testing/README.md`
- Symbols:
  - `createTestRenderer`
  - `mockInput`
  - `mockMouse`
  - `renderOnce`
  - `captureCharFrame`
  - `resize`
  - `TestRecorder`
- Evidence:
  - OpenTUI provides deterministic terminal UI test utilities suitable for this frontend.
