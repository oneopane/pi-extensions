# 05 — Testing, rollout, migration, observability, rollback, and risks

## Testing strategy

Testing should be layered. Prefer narrow deterministic tests over broad interactive manual runs.

## Unit tests

### ANSI bridge tests

Target: `pi-tui-compat/ansi-styled-text.ts`

Cases:

- plain string -> one plain `StyledText` chunk;
- bold/dim/italic/underline/strikethrough/reverse;
- reset all (`0`) and selective resets (`22`, `23`, `24`, `27`, `29`, `39`, `49`);
- 16-color foreground/background;
- 256-color foreground/background;
- 24-bit RGB foreground/background;
- nested style changes;
- malformed/truncated escape sequences;
- OSC 8 hyperlinks if supported;
- stripping unsupported control sequences;
- per-line reset behavior.

Acceptance:

- Visible text is preserved.
- Styles produce expected OpenTUI chunks.
- Malformed input never throws.

### Key bridge tests

Target: `pi-tui-compat/key-event-bridge.ts`

Cases:

- printable characters;
- enter/return;
- escape;
- tab/shift-tab;
- arrows;
- home/end/page up/page down;
- backspace/delete;
- ctrl/meta/shift combinations where raw is present;
- fallback synthesis when raw is missing;
- bracketed paste conversion.

Acceptance:

- Representative Pi TUI components receive expected raw input strings.

### Cursor marker tests

Target: `pi-tui-compat/cursor-marker-bridge.ts`

Cases:

- marker at start/middle/end;
- marker with ANSI before it;
- marker with wide characters before it;
- multiple markers (choose first or deterministic policy);
- no marker.

Acceptance:

- Marker is stripped.
- Row/column coordinates are correct or documented as best effort.

### Dialog controller tests

Targets:

- `extension-ui/dialog-controller.ts`
- `OpenTuiExtensionUIContext.select/confirm/input/editor`

Cases:

- submit/confirm paths;
- cancel/Esc paths;
- abort signal;
- timeout;
- focus restoration;
- active dialog cleanup on session replacement.

Acceptance:

- Promise return values match Pi docs.
- Timers/listeners are cleaned.

### Widget/status/footer state tests

Targets:

- `shell/widgets.ts`
- `shell/status-bar.ts`
- `shell/working-indicator.ts`

Cases:

- set/update/clear status;
- multiple status keys deterministic order;
- widget above/below placement;
- widget truncation;
- working indicator custom/hidden/default frames.

Acceptance:

- State transitions are deterministic and renderable.

## OpenTUI test renderer tests

Use `@opentui/core/testing`:

- `createTestRenderer({ width, height })`
- `mockInput`
- `mockMouse`
- `renderOnce()`
- `captureCharFrame()`
- `resize()`
- `TestRecorder`

High-value frame tests:

1. Shell layout at 80x24.
2. User + assistant markdown message.
3. Streaming assistant updates mutate one renderable.
4. Tool fallback start/update/end.
5. Select dialog navigation and selection.
6. Input dialog typing and submit.
7. Above/below widgets.
8. Footer statuses.
9. Compatibility wrapper rendering ANSI-styled Pi component.
10. Resize with active dialog/widget/timeline.

Guidelines:

- Avoid asserting exact full-screen frames unless stable; prefer targeted text/region assertions.
- Use fixed widths/heights.
- Disable animations or use fake clocks where possible.
- Do not run real model calls.

## Pi SDK/session integration tests

Use in-memory sessions and deterministic extensions.

Recommended setup:

- `SessionManager.inMemory()`.
- In-memory/settings test configuration.
- Dummy/deterministic model from this repo if an actual prompt/agent turn is needed.
- Inline extension factories through `DefaultResourceLoader({ extensionFactories: [...] })` where possible.

Integration test cases:

### Extension binding and `ctx.hasUI`

Extension:

- on `session_start`, assert `ctx.hasUI === true`;
- call `ctx.ui.notify("loaded")`;
- call `ctx.ui.setStatus("test", "ok")`.

Acceptance:

- No extension error.
- Notification/status render.

### Session replacement rebind

Extension:

- increments a session-start counter;
- sets status to current session id/name.

Test:

- call `runtime.newSession()`;
- verify old subscription removed;
- verify extension bound to new session;
- verify stale UI cleared/recreated.

### Dialog extension command

Extension:

- registers `/ask-confirm` command;
- handler awaits `ctx.ui.confirm()` and writes status/notification.

Test:

- invoke through `session.prompt("/ask-confirm")`;
- use mock input to choose Yes/No;
- assert command completes and status matches.

### Tool gate extension

Extension:

- on `tool_call` for dangerous bash, asks `ctx.ui.confirm()`;
- blocks if false.

Test:

- simulate tool_call through runner if possible, or run deterministic tool flow if practical.

Acceptance:

- Blocking return is honored.

### Custom renderer extension

Extension:

- registers a custom message renderer or custom tool renderer returning a Pi TUI `Text` component.

Acceptance:

- Wrapper displays output.
- Throwing renderer falls back.

## Manual exploratory tests

Manual tests remain necessary for terminal-specific behavior:

- real terminal resize;
- truecolor and 256-color themes;
- Kitty keyboard protocol;
- IME cursor placement;
- mouse scroll/focus;
- system notifications;
- OSC 52 clipboard if later supported;
- large transcripts and scroll performance.

Suggested manual extension examples:

- `examples/extensions/rpc-demo.ts` for simple UI protocol coverage.
- `examples/extensions/permission-gate.ts` for confirm-on-tool-call.
- `examples/extensions/status-line.ts` for statuses.
- `examples/extensions/widget-placement.ts` for widgets.
- `examples/extensions/custom-footer.ts` and `custom-header.ts` for component factories.
- `examples/extensions/message-renderer.ts` for custom message rendering.
- `examples/extensions/modal-editor.ts` for custom editor compatibility.
- `examples/extensions/snake.ts` or another simple game for `ctx.ui.custom()` key handling.

Manual acceptance should be captured in a compatibility matrix before GA.

## Rollout plan

### Stage 1 — Developer preview

Scope:

- OpenTUI shell.
- In-process Pi SDK runtime.
- Tier 1 `ExtensionUIContext` methods.
- Basic timeline and prompt submission.
- Simple dialogs/status/string widgets.

Distribution:

- Package-local binary or script.
- Not the default Pi frontend.
- Clearly labeled experimental.

Exit criteria:

- Simple extension examples pass tests.
- No terminal corruption on normal exit/errors.

### Stage 2 — Compatibility preview

Scope:

- ANSI bridge.
- Pi TUI component wrapper display + key input.
- Component widgets/footer/header.
- Custom message/tool renderer wrapping.
- Autocomplete provider composition.

Distribution:

- Still opt-in.
- Publish compatibility matrix.

Exit criteria:

- Representative real extensions work without changes.
- Known partial support is documented.

### Stage 3 — Custom UI/editor preview

Scope:

- `ctx.ui.custom()` non-overlay and overlay modes.
- `setEditorComponent()` custom editor support.
- Cursor marker/IME best effort.
- More built-in commands/selectors.

Exit criteria:

- Custom editor and custom UI examples pass.
- Manual terminal tests pass on at least macOS Terminal/iTerm2/Ghostty/WezTerm or chosen baseline.

### Stage 4 — GA candidate

Scope:

- Performance pass for large transcripts.
- Terminal capability fallback policy.
- Docs and debug/diagnostics complete.
- Upgrade/rollback path documented.

Exit criteria:

- No known data-loss/session corruption issues.
- Stale session/reload cases tested.
- Extension compatibility tier clearly documented.

## Migration plan

No migration is required for existing Pi sessions or extensions if the frontend uses the SDK and existing extension loading/resource discovery.

Compatibility expectations:

- Existing extensions using Tier 1 UI should work unchanged.
- Extensions relying on native Pi TUI custom components should work only after compatibility wrapper stages are complete.
- Extensions importing `@earendil-works/pi-tui` remain source-compatible because the frontend invokes their factories with Pi-compatible objects, not OpenTUI-native objects.
- OpenTUI-native plugin slots, if introduced, are additive and should not replace Pi extension APIs.

## Observability

### Runtime diagnostics

Display and optionally log:

- SDK runtime diagnostics.
- extension load errors;
- extension event errors;
- UI adapter errors;
- custom renderer failures;
- compatibility wrapper unsupported feature warnings;
- OpenTUI renderer errors;
- session replacement failures.

### UI surfaces

- Footer/status icon for warnings.
- Expandable diagnostics panel or command.
- Timeline warning rows for extension/rendering failures that affect visible content.
- Debug log path configured by option/environment.

### Metrics worth tracking

- render frame duration / dropped frames if OpenTUI exposes it;
- timeline child count;
- ANSI bridge parse time for large components;
- custom component render count;
- stale async autocomplete cancellations;
- active timers/listeners count in tests.

## Rollback plan

Since this is an alternate frontend:

- Users can return to native Pi TUI by running the normal `pi` command.
- No session format changes should be made by the frontend beyond normal SDK session writes.
- If a frontend bug corrupts only UI state, restart the frontend.
- If a session replacement fails, rely on `AgentSessionRuntime` error propagation and keep/restore old session according to SDK behavior.
- Feature flags should allow disabling:
  - Pi TUI component wrapper;
  - custom editor support;
  - custom message/tool renderer wrapping;
  - OpenTUI-native slots;
  - split-footer mode if added.

## Risks and mitigations

### Risk: Pi internal APIs are needed but not public

Impact: package in this repo may need to import unstable `dist/...` paths or duplicate logic.

Mitigation:

- Prefer public SDK exports.
- Keep internal imports behind small adapter modules.
- Document every internal import.
- Upstream missing helper exports if the frontend graduates.

### Risk: Full `@earendil-works/pi-tui` component compatibility is harder than expected

Impact: `ctx.ui.custom()`, custom footer/header/editor, and renderers may only partially work.

Mitigation:

- Tier compatibility.
- Implement string/simple UI first.
- Build wrapper with real extension examples and tests.
- Provide visible diagnostics and fallback renderers.

### Risk: ANSI parsing mismatch

Impact: colors/styles from Pi components may render incorrectly.

Mitigation:

- Unit-test ANSI bridge thoroughly.
- Keep raw ANSI stripped fallback.
- Compare against native Pi screenshots/output for representative components.

### Risk: Key event mismatch

Impact: custom Pi components/editors may not respond to keys like native TUI.

Mitigation:

- Prefer `KeyEvent.raw`.
- Add synthesis only for common keys.
- Test with real components using `matchesKey()`.
- Document unsupported exotic terminal sequences.

### Risk: Cursor/IME support incomplete

Impact: custom editors/inputs using Pi `CURSOR_MARKER` may not position IME correctly.

Mitigation:

- Keep default OpenTUI `TextareaRenderable` as supported editor.
- Implement cursor marker bridge with tests.
- Mark custom editor IME compatibility as partial until manually verified.

### Risk: Session replacement stale context bugs

Impact: extensions may use old captured contexts after reload/session replacement and produce errors.

Mitigation:

- Follow native lifecycle: `setBeforeSessionInvalidate`, `setRebindSession`, `bindExtensions` per new session.
- Let Pi stale-context checks throw.
- Render extension errors clearly.
- Add regression tests for `newSession`, `fork`, `switchSession`, and `reload`.

### Risk: OpenTUI Bun-first status conflicts with Pi runtime expectations

Impact: frontend may not run under Node if Pi users expect Node.

Mitigation:

- Declare Bun requirement for MVP.
- Avoid Bun-specific APIs in frontend code where possible, matching OpenTUI guidance.
- Revisit Node support when OpenTUI supports it.

### Risk: Performance with large transcripts

Impact: timeline may become slow or memory-heavy.

Mitigation:

- Use `ScrollBoxRenderable` viewport culling.
- Reuse renderables by message/tool id.
- Avoid reparsing full markdown/ANSI on every frame.
- Consider split-footer or virtualized transcript later.

### Risk: Over-divergence from native Pi UX

Impact: users/extensions see surprising behavior.

Mitigation:

- Use native interactive mode as reference.
- Preserve extension-visible semantics first, visual fidelity second.
- Maintain compatibility matrix and known differences.

## Known non-goals for MVP

- Pixel-perfect native Pi TUI clone.
- Full upstream Pi mode integration.
- Full OpenTUI native plugin API.
- Split-footer scrollback mode.
- Advanced image rendering parity.
- All built-in interactive commands/selectors.
- Guaranteed compatibility with arbitrary terminal escape tricks in custom components.

## Suggested validation commands

Exact commands depend on implementation location. For Option A:

```bash
# package-local while iterating
cd packages/opentui-pi-frontend
bun run typecheck
bun run test

# repo-level before final review
cd /Users/oneopane/Documents/code/pi-extensions
bun run typecheck
bun run test
```

If tests add or modify repo-wide infrastructure, read `/Users/oneopane/Documents/code/pi-extensions/TESTING.md` first and update it as needed.
