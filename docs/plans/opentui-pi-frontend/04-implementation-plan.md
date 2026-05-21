# 04 — Atomic implementation plan

This plan assumes implementation Option A: a new package at `packages/opentui-pi-frontend/`. If maintainers choose upstream Pi instead, keep the same phases and adapt paths.

Each step should be reviewable independently. Do not skip tests for earlier phases before starting compatibility work.

## Phase 0 — Confirmation and package setup

### Step 0.1 — Confirm implementation location

Goal: avoid building in the wrong repo/package.

Tasks:

- Confirm whether maintainers want:
  - `packages/opentui-pi-frontend/` in this repo;
  - upstream Pi mode;
  - separate package/repo.
- Confirm target runtime support: Bun-only for MVP or Node compatibility requirement.
- Confirm whether custom Pi TUI components are MVP-blocking or can be tiered.

Output:

- Updated `open-questions.md` or decision log if this RFC package is maintained.

Tests:

- None.

### Step 0.2 — Add package skeleton

Depends on: Step 0.1.

Tasks:

- Add `packages/opentui-pi-frontend/package.json`.
- Add `tsconfig.json`.
- Add `AGENTS.md` with package-local implementation rules.
- Add empty `src/index.ts`, `src/cli.ts`, and initial test directory.
- Add package-local scripts for typecheck/test.
- Update root package/workspace/test docs only if required by repo conventions.

Acceptance criteria:

- Package can typecheck with no frontend behavior.
- Root extension manifest does not auto-load this package as a Pi extension.

Validation:

- `bun run typecheck` package-local or repo-local equivalent.

## Phase 1 — OpenTUI shell and app lifecycle

### Step 1.1 — Create minimal OpenTUI renderer shell

Depends on: Step 0.2.

Tasks:

- Implement `OpenTuiPiApp` constructor and renderer creation.
- Use `createCliRenderer({ screenMode: "alternate-screen", exitOnCtrlC: false })` or equivalent.
- Build root column layout with header, timeline, pending queue, working row, above-editor widgets, editor, below-editor widgets, footer.
- Use `TextareaRenderable` as default editor.
- Add shutdown/destroy path that always calls `renderer.destroy()`.

Acceptance criteria:

- A minimal app renders and exits cleanly.
- Tests can instantiate shell with `createTestRenderer()` or a test-mode renderer abstraction.

Tests:

- Shell snapshot/frame test: root regions appear.
- Destroy test: renderer cleanup called once.

### Step 1.2 — Implement editor prompt submission basics

Depends on: Step 1.1.

Tasks:

- Add `prompt-submission.ts`.
- Wire editor submit key to an injected `submitPrompt(text)` callback.
- Clear editor on accepted submit.
- Add basic follow-up/steer mode hooks but leave full queue UI for later.

Acceptance criteria:

- Typing text and pressing submit invokes callback with text.
- Empty submit is ignored or mapped to exit behavior per chosen UX.

Tests:

- OpenTUI mock keyboard input submits text.
- Multi-line text behavior is deterministic.

## Phase 2 — Pi runtime embedding

### Step 2.1 — Create SDK runtime factory

Depends on: Phase 1.

Tasks:

- Implement `create-runtime.ts` using Pi SDK helpers.
- Support cwd, agentDir, session manager options.
- Use `createAgentSessionRuntime()` for replacement-capable runtime.
- Surface diagnostics to app.

Acceptance criteria:

- Can create an in-memory runtime in tests.
- Can create a persistent runtime manually in dev.

Tests:

- In-memory runtime creation test with no prompt.
- Diagnostics are captured and renderable/displayable.

### Step 2.2 — Subscribe to session events and render generic timeline

Depends on: Step 2.1.

Tasks:

- Implement `session-event-router.ts` and `session-render-state.ts`.
- Render basic user messages, assistant streaming text, and message completion.
- Use `MarkdownRenderable` for assistant text.
- Add timeline `ScrollBoxRenderable` sticky bottom.

Acceptance criteria:

- A deterministic assistant text stream appears in the timeline.
- Streaming updates mutate the existing message renderable instead of adding duplicates.

Tests:

- Fake session event unit tests for router state.
- OpenTUI frame test for user + assistant message.

### Step 2.3 — Implement tool event rendering fallback

Depends on: Step 2.2.

Tasks:

- Add `ToolExecutionRenderable` fallback.
- Track tool components by `toolCallId`.
- Render start/update/end, error state, and expansion state.
- Display raw text content from tool results.

Acceptance criteria:

- Tool lifecycle events update a single row.
- Error and success states are visually distinguishable.

Tests:

- Tool start/update/end router test.
- Frame test for success/error fallback.

## Phase 3 — Extension binding foundation

### Step 3.1 — Implement no-frills `OpenTuiExtensionUIContext` Tier 1 methods

Depends on: Phase 2.

Tasks:

- Create `OpenTuiExtensionUIContext.ts`.
- Implement:
  - `notify`
  - `setStatus`
  - `setTitle`
  - `setEditorText`
  - `getEditorText`
  - `pasteToEditor` basic text insertion
  - `getToolsExpanded`
  - `setToolsExpanded`
- Provide safe no-op diagnostics for unsupported methods initially.

Acceptance criteria:

- Context object satisfies `ExtensionUIContext` type.
- Basic fire-and-forget methods visibly update shell state.

Tests:

- Direct unit tests against context with test shell.
- Status and editor text frame tests.

### Step 3.2 — Bind extensions to current session

Depends on: Step 3.1.

Tasks:

- Implement `bind-current-session-extensions.ts`.
- Call `session.bindExtensions({ uiContext, commandContextActions, abortHandler, shutdownHandler, onError })`.
- Add extension error display.
- Ensure `ctx.hasUI` is true for bound extensions.

Acceptance criteria:

- A test extension receives `session_start` and can call `ctx.ui.notify()`.
- Extension errors are displayed but do not crash app.

Tests:

- In-memory session + inline extension factory test.
- `ctx.hasUI` assertion extension.

### Step 3.3 — Implement session replacement rebind lifecycle

Depends on: Step 3.2.

Tasks:

- Hook `runtime.setBeforeSessionInvalidate()` to reset extension UI.
- Hook `runtime.setRebindSession()` to:
  - unsubscribe old session;
  - bind extensions for new session;
  - resubscribe;
  - render current state.
- Add stale UI cleanup for statuses/widgets/dialogs/editors even if not all are implemented yet.

Acceptance criteria:

- `newSession()` rebinds extensions and old listeners do not receive events.
- Old extension UI artifacts are cleared before replacement.

Tests:

- Runtime replacement test with extension `session_start` counter.
- Assert old status/widget is cleared or reinitialized deterministically.

## Phase 4 — Dialogs and simple extension compatibility

### Step 4.1 — Dialog controller foundation

Depends on: Phase 3.

Tasks:

- Implement `dialog-controller.ts`.
- Add modal overlay region and focus restoration.
- Add common open/close lifecycle, active dialog guard, timers, abort handling.

Acceptance criteria:

- Can open and close a generic modal in tests.
- Focus returns to editor after close.

Tests:

- Open/close frame test.
- Abort signal closes modal and cleans listeners.

### Step 4.2 — Implement `select` and `confirm`

Depends on: Step 4.1.

Tasks:

- Use `SelectRenderable` inside dialog frame.
- Implement keyboard navigation and selection.
- Implement Esc/cancel.
- Implement timeout countdown display.

Acceptance criteria:

- `select` resolves selected string.
- Esc/abort/timeout resolves `undefined`.
- `confirm` returns true for Yes and false for No/cancel/timeout.

Tests:

- Mock keyboard select/confirm paths.
- Timeout with fake/test clock if available.

### Step 4.3 — Implement `input` and `editor` dialogs

Depends on: Step 4.1.

Tasks:

- Use `InputRenderable` for input dialog.
- Use `TextareaRenderable` for editor dialog.
- Wire submit/cancel keybindings.
- Preserve prefill/placeholder behavior.

Acceptance criteria:

- Input/editor dialogs match return semantics from Pi docs.
- Multiline editor preserves newlines.

Tests:

- Mock typing and submit.
- Cancel/abort paths.

### Step 4.4 — Validate RPC-demo-level extension compatibility

Depends on: Steps 4.2–4.3.

Tasks:

- Create a local test extension mirroring `examples/extensions/rpc-demo.ts` behavior.
- Exercise `select`, `confirm`, `input`, `editor`, `notify`, `setStatus`, `setWidget`, `setTitle`, `setEditorText`.

Acceptance criteria:

- Simple RPC-supported extension UI works without extension changes.

Tests:

- Integration test using in-memory session and test renderer.

## Phase 5 — Widgets, footer/header, and working UI

### Step 5.1 — String widgets above/below editor

Depends on: Phase 4.

Tasks:

- Implement `widgets.ts` registry.
- Support `placement: "aboveEditor" | "belowEditor"`.
- Bound/truncate large widget line arrays.
- Clear widgets on `undefined` and session replacement.

Acceptance criteria:

- Multiple keyed widgets render in deterministic order.
- Clearing one widget leaves others intact.

Tests:

- Widget registry unit tests.
- Frame tests for above/below placement.

### Step 5.2 — Working message/visibility/indicator

Depends on: Phase 4.

Tasks:

- Implement working row state.
- Support default and custom message.
- Support static/custom frame indicators and hidden indicator.
- Animate only when needed; stop timers on destroy/replacement.

Acceptance criteria:

- Extension can customize/hide/restore working indicator.
- No timer leaks on app destroy.

Tests:

- Unit tests for state transitions.
- Fake timer animation test if available.

### Step 5.3 — Footer and header replacement placeholders

Depends on: Phase 5.1.

Tasks:

- Implement built-in footer/status bar.
- Add `setFooter(factory)` and `setHeader(factory)` plumbing, initially with diagnostic if Pi component wrapper is not ready.
- Ensure undefined restores built-in chrome.

Acceptance criteria:

- Built-in footer shows status map.
- Replacement API does not crash and has documented behavior before wrapper support.

Tests:

- Status/footer frame tests.
- Restore built-in footer test.

## Phase 6 — ANSI bridge and Pi TUI component wrapper

### Step 6.1 — Implement ANSI-to-`StyledText` bridge

Depends on: Phase 3, can run in parallel with Phase 4/5 after package setup.

Tasks:

- Parse SGR into OpenTUI `StyledText` chunks.
- Support reset, bold/dim/italic/underline/strikethrough/reverse.
- Support 16-color, 256-color, and truecolor foreground/background.
- Strip unsupported control sequences safely.
- Consider OSC 8 hyperlinks.

Acceptance criteria:

- Plain text preserved.
- Styles split into chunks correctly.
- Malformed ANSI does not throw.

Tests:

- Exhaustive unit tests for SGR combinations/resets/colors.

### Step 6.2 — Implement key/paste event bridge

Depends on: Step 6.1 can be independent.

Tasks:

- Convert OpenTUI `KeyEvent` to Pi raw terminal input.
- Prefer `key.raw`; synthesize known keys when needed.
- Convert `PasteEvent` bytes to bracketed paste sequence.
- Add key release support helper.

Acceptance criteria:

- Arrow/enter/escape/tab/backspace/delete/home/end/page keys produce expected sequences.
- Printable text uses expected sequence/raw.

Tests:

- Unit tests for representative key events.

### Step 6.3 — Implement `PiTuiComponentRenderable` display-only mode

Depends on: Step 6.1.

Tasks:

- Wrap a Pi `Component` and call `render(width)`.
- Convert output through ANSI bridge.
- Display as OpenTUI text.
- Implement cache invalidation and disposal.

Acceptance criteria:

- A simple Pi component renders styled text in OpenTUI.
- `invalidate()` causes rerender.
- Width changes call Pi `render(width)` with new width.

Tests:

- Test renderer frame tests.
- Render count/cache tests.

### Step 6.4 — Add focus/key/paste forwarding to wrapper

Depends on: Steps 6.2–6.3.

Tasks:

- Make wrapper focusable.
- Implement `handleKeyPress`/`handlePaste` forwarding.
- Subscribe/unsubscribe keyrelease when component wants it.
- Call `requestRender()` after input.

Acceptance criteria:

- Interactive Pi component receives raw key input.
- Paste reaches component.
- Key release reaches `wantsKeyRelease` component.

Tests:

- Mock input test with fake Pi component recording input.

### Step 6.5 — Cursor marker bridge

Depends on: Step 6.3.

Tasks:

- Detect Pi `CURSOR_MARKER` in component output.
- Strip marker from visible output.
- Compute cursor coordinates.
- Integrate with OpenTUI cursor positioning or documented fallback.

Acceptance criteria:

- Cursor marker is not visible.
- Cursor position can be asserted if test renderer exposes it; otherwise bridge returns coordinates in unit tests.

Tests:

- Unit tests for marker position with ANSI and wide text.

## Phase 7 — Component-backed extension UI

### Step 7.1 — Component widgets/footer/header

Depends on: Phase 6.

Tasks:

- Invoke widget/footer/header factories with `PiTuiFacade` and Pi theme.
- Wrap returned Pi components.
- Dispose previous components.
- Restore built-ins on undefined.

Acceptance criteria:

- Existing component widget examples render.
- Footer/header replacement works and restores.

Tests:

- Fake component factory tests.
- Disposal tests.

### Step 7.2 — `ctx.ui.custom()` editor replacement mode

Depends on: Phase 6.

Tasks:

- Implement non-overlay `custom()` by replacing editor region with wrapped component.
- Provide `done(result)` callback that closes component and resolves promise.
- Save/restore editor text like native mode.
- Restore focus.

Acceptance criteria:

- Simple custom component can resolve a value on Enter and cancel on Escape.
- Editor returns after close.

Tests:

- Mock key custom component test.

### Step 7.3 — `ctx.ui.custom()` overlay mode

Depends on: Step 7.2.

Tasks:

- Map `overlay: true` and `overlayOptions` to OpenTUI absolute overlay/modal positioning.
- Implement `onHandle` with hide/show/focus where practical.
- Respect non-capturing if supported/needed.

Acceptance criteria:

- Overlay custom component appears above shell and resolves.
- Handle visibility controls work or documented subset passes tests.

Tests:

- Overlay frame/focus tests.

### Step 7.4 — Custom editor component support

Depends on: Phase 6, Step 7.2.

Tasks:

- Implement `PiTuiEditorRenderable`.
- Wire `onSubmit`, `onChange`, `setAutocompleteProvider`, text preservation, and paste.
- Implement `setEditorComponent()` and `getEditorComponent()`.
- Restore default editor on undefined or session replacement.

Acceptance criteria:

- A simple Pi `EditorComponent` can submit prompts.
- Existing modal editor-style extension can swap editor without crashing.

Tests:

- Fake editor component tests for set/get/submit/change/paste.

## Phase 8 — Autocomplete compatibility

### Step 8.1 — Base autocomplete provider

Depends on: Phase 2/3.

Tasks:

- Build base provider for slash commands, prompt templates, skills, and file paths.
- Prefer public Pi/Pi-TUI provider if available; otherwise implement minimal provider.
- Integrate with `TextareaRenderable` cursor/text APIs.

Acceptance criteria:

- `/` completion shows built-in/extension/prompt/skill commands.
- Applying completion updates editor text and cursor.

Tests:

- Provider unit tests.
- Editor integration test.

### Step 8.2 — Extension provider composition

Depends on: Step 8.1.

Tasks:

- Implement `addAutocompleteProvider(factory)`.
- Compose wrappers in order.
- Cancel stale requests with `AbortController`.
- Render suggestions overlay/list.

Acceptance criteria:

- Extension provider can override/delegate to current provider.
- Stale async suggestions do not mutate UI.

Tests:

- Composition unit tests.
- Async cancellation test.

## Phase 9 — Custom tool/message renderer compatibility

### Step 9.1 — Custom message renderer wrapping

Depends on: Phase 6.

Tasks:

- Query registered message renderer from `session.extensionRunner.getMessageRenderer(customType)` or available API.
- Invoke renderer with message, expanded state, and Pi theme.
- Wrap returned Pi component.
- Fallback to native markdown box on undefined/throw.

Acceptance criteria:

- `pi.registerMessageRenderer()` extension output appears.
- Throwing renderer falls back without crash.

Tests:

- Fake renderer extension tests.

### Step 9.2 — Custom tool renderer wrapping

Depends on: Phase 6 and Step 2.3.

Tasks:

- Retrieve `ToolDefinition` for tool name from `session.getToolDefinition()`.
- Invoke `renderCall` and `renderResult` with a context matching Pi's `ToolRenderContext` semantics.
- Preserve `context.state`, `lastComponent`, `invalidate`, expanded/isPartial/isError fields.
- Wrap returned Pi components.
- Fallback on throw.

Acceptance criteria:

- Custom tool renderers display call/result.
- `lastComponent` reuse works across updates.
- `context.invalidate()` causes rerender.

Tests:

- Fake tool definition tests.
- Partial update then final result test.

### Step 9.3 — OpenTUI-native built-in rich renderers

Depends on: Step 2.3; can happen before or after custom wrapper.

Tasks:

- Add native renderers for read/code output with `CodeRenderable`.
- Add edit/write diffs with `DiffRenderable`.
- Add bash output with code/text and truncation affordances.
- Add grep/find/ls compact renderers.

Acceptance criteria:

- Built-in tools are readable and close to native Pi visual hierarchy.
- Expansion state reveals details.

Tests:

- Snapshot/frame tests for representative built-in tool results.

## Phase 10 — Built-in commands and UX parity

### Step 10.1 — Minimal built-in command router

Depends on: Phase 2.

Tasks:

- Implement essential built-in interactive commands not exposed through `pi.getCommands()`:
  - `/new`
  - `/resume`
  - `/fork`
  - `/clone`
  - `/tree`
  - `/model`
  - `/thinking` or settings equivalent
  - `/reload`
  - `/help` minimal
- Keep extension commands routed through `session.prompt()` as Pi already handles them.

Acceptance criteria:

- Common session/model flows work in OpenTUI frontend.
- Built-in commands do not conflict with extension commands unexpectedly.

Tests:

- Command parser/router unit tests.
- Runtime replacement tests for `/new` and `/fork` if deterministic.

### Step 10.2 — Selectors for model/session/tree/settings

Depends on: Step 10.1 and dialog controller.

Tasks:

- Build OpenTUI-native selectors using `SelectRenderable` and dialogs.
- Implement tree/session specific keybindings as needed.
- Match native behavior where practical, not necessarily pixel-perfect.

Acceptance criteria:

- Users can switch model/session and navigate/fork through UI.

Tests:

- Selector unit/frame tests.

## Phase 11 — Hardening and release readiness

### Step 11.1 — Terminal capability and resize hardening

Tasks:

- Handle terminal resize across timeline/editor/widgets/dialogs.
- Detect/handle missing truecolor, mouse, notification support if needed.
- Bound widget/dialog sizes on small terminals.

Acceptance criteria:

- No crashes on narrow/short test renderer sizes.
- Dialogs remain usable at minimum supported size or show clear fallback.

Tests:

- Resize tests at 40x12, 80x24, 120x40.

### Step 11.2 — Observability and debug logs

Tasks:

- Add structured frontend diagnostics sink.
- Expose compatibility warnings in UI and optional log file.
- Avoid uncontrolled `console.log` while renderer active.

Acceptance criteria:

- Extension/component/renderer warnings are visible and testable.

Tests:

- Diagnostics sink unit tests.

### Step 11.3 — Documentation and examples

Tasks:

- Add package README with usage, compatibility tiers, known gaps.
- Add example extension compatibility matrix.
- Add testing instructions.

Acceptance criteria:

- A new agent/user can run the frontend and understand supported extension UI.

Tests:

- Docs only; no runtime tests.

## Suggested first vertical slice

If implementation needs a short proof-of-concept, use this slice:

1. Package skeleton.
2. OpenTUI shell + default editor.
3. In-memory Pi runtime.
4. Session subscribe/render assistant text.
5. Bind extension UI context with `notify`, `setStatus`, `setEditorText`, `getEditorText`.
6. Add `select`/`confirm` dialogs.
7. Test a permission-gate-style extension that blocks a dangerous bash command through `ctx.ui.confirm()`.

This proves the key architecture — in-process SDK, real `ExtensionUIContext`, OpenTUI rendering, and extension-driven user interaction — before investing in custom component compatibility.
