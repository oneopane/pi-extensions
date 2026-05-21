# 03 — File-level change plan

## Current relevant external files

### Pi installed package references

These files define the contracts an implementation should target:

| Path | Symbols / relevance |
|---|---|
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md` | SDK embedding, `createAgentSession()`, `createAgentSessionRuntime()`, session replacement guidance. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md` | Canonical extension API and `ctx.ui` behavior. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/tui.md` | Pi TUI `Component`, `Focusable`, `CURSOR_MARKER`, overlay/custom component patterns. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/rpc.md` | RPC extension UI sub-protocol and degraded/no-op methods. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/themes.md` | Pi theme tokens and color formats. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/keybindings.md` | Namespaced Pi keybinding ids and key format. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts` | Exact `ExtensionUIContext`, `ExtensionContext`, `EditorFactory`, `AutocompleteProviderFactory`, `WorkingIndicatorOptions`. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/agent-session.d.ts` | `AgentSession`, `ExtensionBindings`, `bindExtensions()`. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/agent-session-runtime.d.ts` | `AgentSessionRuntime`, `setRebindSession()`, `setBeforeSessionInvalidate()`, replacement methods. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/runner.js` | `noOpUIContext`, `ExtensionRunner.setUIContext()`, `ExtensionRunner.hasUI()`. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/interactive-mode.js` | Native full UI implementation; `createExtensionUIContext()`, `bindCurrentSessionExtensions()`, widget/footer/header/custom editor methods. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/modes/rpc/rpc-mode.js` | Limited RPC `createExtensionUIContext()` reference. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/tool-execution.js` | How native mode invokes `renderCall`/`renderResult` and falls back. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/components/custom-message.js` | How native mode invokes `registerMessageRenderer()` output and falls back. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-tui/dist/tui.d.ts` | Installed Pi TUI `Component`, `Focusable`, `TUI`, overlays. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-tui/dist/editor-component.d.ts` | Pi TUI `EditorComponent` interface. |
| `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-tui/dist/autocomplete.d.ts` | Pi autocomplete interfaces. |

### OpenTUI references

| Path | Symbols / relevance |
|---|---|
| `/tmp/opentui/AGENTS.md` | OpenTUI repo guidance; Bun preference; portable API expectation; testing notes. |
| `/tmp/opentui/README.md` | Package map and runtime status. |
| `/tmp/opentui/packages/web/src/content/docs/getting-started.mdx` | `createCliRenderer()` quick start; Bun-exclusive status. |
| `/tmp/opentui/packages/web/src/content/docs/core-concepts/renderer.mdx` | renderer lifecycle, screen modes, scrollback APIs, terminal title/notifications/destroy. |
| `/tmp/opentui/packages/web/src/content/docs/core-concepts/renderables.mdx` | renderable tree, focus, mouse/keyboard events. |
| `/tmp/opentui/packages/web/src/content/docs/core-concepts/layout.mdx` | Yoga/flexbox layout. |
| `/tmp/opentui/packages/web/src/content/docs/core-concepts/keyboard.mdx` | `KeyEvent.raw`, paste events, Kitty keyboard protocol. |
| `/tmp/opentui/packages/web/src/content/docs/components/input.mdx` | `InputRenderable`. |
| `/tmp/opentui/packages/web/src/content/docs/components/textarea.mdx` | `TextareaRenderable`, submit, editing APIs, traits. |
| `/tmp/opentui/packages/web/src/content/docs/components/select.mdx` | `SelectRenderable`, `ITEM_SELECTED`. |
| `/tmp/opentui/packages/web/src/content/docs/components/scrollbox.mdx` | `ScrollBoxRenderable`, sticky scroll, viewport culling. |
| `/tmp/opentui/packages/web/src/content/docs/components/markdown.mdx` | `MarkdownRenderable`, streaming mode. |
| `/tmp/opentui/packages/web/src/content/docs/components/diff.mdx` | `DiffRenderable`. |
| `/tmp/opentui/packages/web/src/content/docs/components/text.mdx` | `TextRenderable`, `StyledText` content. |
| `/tmp/opentui/packages/web/src/content/docs/plugins/slots.mdx` | shared plugin slot model. |
| `/tmp/opentui/packages/web/src/content/docs/plugins/core.mdx` | `createCoreSlotRegistry`, `registerCorePlugin`, `SlotRenderable`. |
| `/tmp/opentui/packages/core/src/lib/styled-text.ts` | `StyledText`, `t`, `fg`, `bg`, style helpers. |
| `/tmp/opentui/packages/core/src/Renderable.ts` | `BaseRenderable`, `Renderable`, focus/key/paste/render lifecycle. |
| `/tmp/opentui/packages/core/src/renderables/Text.ts` | `TextRenderable.content`. |
| `/tmp/opentui/packages/core/src/renderables/TextBufferRenderable.ts` | measurement, wrapping, `plainText`, `scrollHeight`, `renderSelf()`. |
| `/tmp/opentui/packages/core/src/lib/KeyHandler.ts` | `KeyEvent`, `PasteEvent`, `InternalKeyHandler`. |
| `/tmp/opentui/packages/core/src/testing/README.md` | `createTestRenderer`, mock input/mouse, frame capture. |

## Implementation location options

### Option A — new package in this repo

Proposed path:

```text
packages/opentui-pi-frontend/
```

Pros:

- Best fit for current RFC package assumptions.
- Atomic and reviewable without modifying upstream Pi.
- Can depend on published `@earendil-works/pi-coding-agent` and `@opentui/core`.
- Can use this repo's dummy model package for tests.

Cons:

- May need to import internal-ish Pi helpers that are not stable public exports.
- May duplicate some native interactive logic.
- Root package manifest may need updates if it should be discoverable/runnable from this monorepo.

Recommendation: **start here** for an experimental frontend.

### Option B — upstream Pi codebase as a new mode

Proposed upstream paths would be inside Pi package source, for example:

```text
packages/coding-agent/src/modes/opentui/
```

Pros:

- Direct access to internal theme, autocomplete, keybinding, and renderer helpers.
- Easier to share native interactive command implementations.
- Could ship as `pi --mode opentui`.

Cons:

- Requires upstream repo changes.
- Larger review surface.
- More risk of coupling to native interactive internals.

Recommendation: pursue after Option A proves the architecture, or choose immediately only if maintainers require first-party mode integration.

### Option C — separate repository/package

Pros:

- Clean distribution and dependency boundaries.
- Can publish independently.

Cons:

- Harder to use this repo's existing test/dummy model setup.
- More coordination overhead.

Recommendation: use only if ownership/distribution needs require it.

## Proposed package file tree for Option A

```text
packages/opentui-pi-frontend/
  AGENTS.md
  README.md
  package.json
  tsconfig.json
  src/
    index.ts
    cli.ts
    create-runtime.ts
    app/
      OpenTuiPiApp.ts
      OpenTuiPiAppOptions.ts
      session-lifecycle.ts
      shutdown.ts
    shell/
      create-shell.ts
      layout.ts
      header.ts
      footer.ts
      status-bar.ts
      notification-center.ts
      working-indicator.ts
      widgets.ts
      theme-palette.ts
    session/
      session-event-router.ts
      session-render-state.ts
      prompt-submission.ts
      queue-state.ts
    messages/
      timeline.ts
      user-message-renderable.ts
      assistant-message-renderable.ts
      thinking-renderable.ts
      tool-execution-renderable.ts
      bash-execution-renderable.ts
      custom-message-renderable.ts
      fallbacks.ts
    extension-ui/
      OpenTuiExtensionUIContext.ts
      bind-current-session-extensions.ts
      dialog-controller.ts
      autocomplete-host.ts
      editor-adapter.ts
      extension-component-registry.ts
      extension-diagnostics.ts
    pi-tui-compat/
      PiTuiComponentRenderable.ts
      PiTuiEditorRenderable.ts
      PiTuiFacade.ts
      ansi-styled-text.ts
      key-event-bridge.ts
      cursor-marker-bridge.ts
      visible-width.ts
    commands/
      built-in-command-router.ts
      model-selector.ts
      session-selector.ts
      tree-selector.ts
      settings-selector.ts
    testing/
      create-test-app.ts
      fake-extension.ts
      deterministic-session.ts
  test/
    ansi-styled-text.test.ts
    key-event-bridge.test.ts
    dialog-controller.test.ts
    extension-ui-context.test.ts
    session-rebind.test.ts
    pi-tui-component-renderable.test.ts
    autocomplete-host.test.ts
    timeline-rendering.test.ts
```

This tree is intentionally modular so implementation agents can work atomically.

## File responsibilities

### Package metadata

#### `packages/opentui-pi-frontend/AGENTS.md`

Package-local agent guidance:

- Do not modify upstream Pi installed package files.
- Keep OpenTUI frontend compatibility behavior documented.
- Prefer deterministic test renderer tests.
- Avoid broad native OpenTUI changes unless a failing test proves a library limitation.

#### `packages/opentui-pi-frontend/package.json`

Expected dependencies:

- `@earendil-works/pi-coding-agent`
- `@opentui/core`
- possibly local repo packages for dummy-model testing if needed

Expected scripts:

- `typecheck`
- `test`
- optional `dev` / `start`

Selection criteria:

- If this package is meant to be runnable directly, add a bin entry.
- If it is experimental-only, keep a package script and avoid root auto-loading.

#### `packages/opentui-pi-frontend/tsconfig.json`

Should align with repo TypeScript/Bun conventions and include `src` and `test`.

### Entry/runtime

#### `src/index.ts`

Exports public programmatic API:

- `runOpenTuiPiFrontend(options)`
- `OpenTuiPiApp`
- option/types needed by tests or embedding.

#### `src/cli.ts`

CLI entry that parses arguments and invokes `runOpenTuiPiFrontend`.

Design note: if upstreaming into Pi later, keep CLI parsing isolated so mode integration can reuse app/runtime code without this CLI.

#### `src/create-runtime.ts`

Builds `AgentSessionRuntime` from SDK helpers.

Expected responsibilities:

- cwd/agentDir/session target handling;
- settings/model/auth/resource loader setup if not delegated;
- passing `sessionStartEvent` through runtime factory;
- returning diagnostics for UI display.

### App and lifecycle

#### `src/app/OpenTuiPiApp.ts`

Top-level orchestrator.

Owns:

- `CliRenderer`;
- shell tree;
- `AgentSessionRuntime`;
- session event subscription;
- extension binding lifecycle;
- shutdown/cleanup.

Should expose small methods used by tests:

- `start()`
- `stop()` / `destroy()`
- `bindCurrentSessionExtensions()`
- `renderCurrentSessionState()`

#### `src/app/session-lifecycle.ts`

Session rebind and invalidation helpers. Keep this separate so lifecycle tests do not need full UI rendering.

### Shell

#### `src/shell/create-shell.ts`

Creates root layout regions and returns strongly typed references.

#### `src/shell/widgets.ts`

Owns keyed above/below editor widget registries.

Must support:

- string-array widgets;
- component-factory widgets through Pi TUI wrapper;
- disposal on replacement/clear;
- max line/height policy.

#### `src/shell/footer.ts` and `status-bar.ts`

Render model, cwd, branch if available, context usage, pending messages, extension statuses, and compatibility diagnostics.

If exact Pi footer data providers are not public, implement only data available through SDK/session and mark git branch support optional.

#### `src/shell/theme-palette.ts`

Maps Pi theme tokens to OpenTUI colors and invalidates renderables on theme changes.

### Session event rendering

#### `src/session/session-event-router.ts`

Converts `AgentSessionEvent` to render-state updates.

Must handle:

- `message_start`, `message_update`, `message_end`;
- `tool_execution_start`, `tool_execution_update`, `tool_execution_end`;
- `queue_update`;
- `compaction_start`/`compaction_end`;
- `auto_retry_start`/`auto_retry_end`;
- `session_info_changed`;
- `thinking_level_changed`;
- `extension_error` if routed through session events or binding error handler.

#### `src/messages/tool-execution-renderable.ts`

OpenTUI equivalent of native `ToolExecutionComponent`.

Should be split into:

- native fallback renderers;
- compatibility renderer invocation/wrapping;
- expansion state handling;
- image handling if supported.

#### `src/messages/custom-message-renderable.ts`

OpenTUI equivalent of native `CustomMessageComponent`.

Should use registered Pi message renderer when present and fallback to markdown box.

### Extension UI

#### `src/extension-ui/OpenTuiExtensionUIContext.ts`

Concrete implementation of `ExtensionUIContext`.

Keep it thin. Delegate to controllers/registries instead of mutating renderables directly.

Constructor dependencies should be explicit:

- renderer/shell refs;
- session/runtime accessors;
- dialog controller;
- widget registry;
- notification center;
- autocomplete host;
- theme bridge;
- Pi TUI compatibility factory;
- diagnostics sink.

#### `src/extension-ui/bind-current-session-extensions.ts`

Equivalent to native `InteractiveMode.bindCurrentSessionExtensions()` but OpenTUI-specific.

This file should be small and heavily tested.

#### `src/extension-ui/dialog-controller.ts`

Owns modal dialogs and timeout/abort behavior.

#### `src/extension-ui/autocomplete-host.ts`

Owns provider composition, suggestion fetching, stale cancellation, overlay rendering, and applying completions to the editor.

#### `src/extension-ui/editor-adapter.ts`

Unifies default `TextareaRenderable` and custom Pi `EditorComponent` wrappers behind a small editor interface:

```ts
interface FrontendEditorAdapter {
  getText(): string;
  setText(text: string): void;
  paste(text: string): void;
  focus(): void;
  setAutocompleteProvider(provider: AutocompleteProvider): void;
}
```

### Pi TUI compatibility

#### `src/pi-tui-compat/ansi-styled-text.ts`

ANSI SGR/OSC parser to OpenTUI `StyledText` chunks.

Test independently and thoroughly.

#### `src/pi-tui-compat/PiTuiComponentRenderable.ts`

Wraps a Pi `Component` in an OpenTUI renderable.

Responsibilities:

- call `render(width)`;
- apply ANSI bridge;
- update text content;
- focus/key/paste forwarding;
- dispose handling;
- invalidation handling;
- cursor marker bridge.

#### `src/pi-tui-compat/PiTuiEditorRenderable.ts`

Specialized wrapper for Pi `EditorComponent`.

Adds:

- `getText`/`setText`/`getExpandedText` delegation;
- submit/change callbacks;
- autocomplete provider delegation;
- editor trait/status handling if needed.

#### `src/pi-tui-compat/key-event-bridge.ts`

Converts OpenTUI `KeyEvent`/`PasteEvent` to Pi raw terminal input strings.

#### `src/pi-tui-compat/cursor-marker-bridge.ts`

Detects Pi `CURSOR_MARKER`, strips it, and provides cursor coordinates to wrapper.

### Tests

Tests should live in package `test/` or colocated `*.test.ts`, following repo conventions chosen during implementation.

High-priority test files:

- `ansi-styled-text.test.ts`
- `dialog-controller.test.ts`
- `extension-ui-context.test.ts`
- `session-rebind.test.ts`
- `pi-tui-component-renderable.test.ts`
- `key-event-bridge.test.ts`

## Root-level changes likely needed if Option A is chosen

Potential root/package files:

| File | Expected change | Review note |
|---|---|---|
| `/Users/oneopane/Documents/code/pi-extensions/package.json` | Add workspace/package script only if repo uses explicit package scripts. | Avoid auto-loading as Pi extension unless requested. |
| `/Users/oneopane/Documents/code/pi-extensions/TESTING.md` | Add package-specific test command if a new package is added. | Required only when tests/scripts are introduced. |
| `/Users/oneopane/Documents/code/pi-extensions/docs/plans/opentui-pi-frontend/*` | This RFC package. | Already created by this design session. |

Root loaded Pi extension manifest should **not** include the frontend package by default. This is an executable/frontend, not a Pi extension.

## Implementation uncertainty and selection criteria

### Public vs internal Pi imports

Some useful native helpers may not be public exports. Implementation agents should prefer public exports from `@earendil-works/pi-coding-agent`. If a needed helper is internal-only:

1. Reimplement the small behavior locally if stable and simple.
2. Add an adapter boundary so an upstream implementation can swap to internal helpers later.
3. Avoid importing `dist/...` internals unless explicitly accepted by maintainers.

Examples likely affected:

- theme registry helpers;
- native built-in selectors;
- built-in tool renderers;
- `CombinedAutocompleteProvider` from `@earendil-works/pi-tui` may be available through Pi's dependency but should be imported from a declared dependency when possible.

### OpenTUI API stability

OpenTUI is Bun-first and under active development. Implementation agents should pin a tested version and isolate usage of lower-level APIs (`Renderable`, buffer drawing, cursor positioning) behind compatibility modules.

### Compatibility wrapper depth

Selection criteria for wrapper internals:

- Start with the simplest implementation that passes real extension examples.
- Move from composed `TextRenderable` to lower-level rendering only when tests prove a limitation.
- Keep ANSI parsing independent so wrapper internals can change.

## Files not expected to change

Unless the implementation location changes, agents should not edit:

- existing `packages/pam/`, `packages/improvement-kit/`, `packages/prompt-workbench/`, `packages/hunkdiff/`, `packages/shared/`, or `packages/dummy-model/` source files;
- installed Pi package files under `/opt/homebrew/lib/node_modules/...`;
- OpenTUI clone files under `/tmp/opentui`.

OpenTUI or Pi upstream changes should require a separate RFC or explicit approval.
