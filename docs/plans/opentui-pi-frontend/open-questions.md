# Open questions

## Blocking before implementation

### 1. Final implementation location

Question: Should the implementation live in this repo as `packages/opentui-pi-frontend`, upstream in Pi as a new mode, or in a separate package/repo?

Recommendation: Start in this repo as an experimental standalone package unless maintainers require upstream-first integration.

Why blocking: file paths, dependency boundaries, and public/internal Pi helper availability differ significantly.

### 2. MVP compatibility bar for Pi TUI custom components

Question: Is arbitrary `ctx.ui.custom()` / custom footer/header/editor / custom renderer compatibility required for MVP, or can MVP launch with dialogs/status/string widgets and documented partial support?

Recommendation: Tier compatibility. MVP should fully support simple extension UI and build the Pi TUI wrapper behind a feature flag or preview label.

Why blocking: this determines whether implementation can ship after Phase 4 or must include Phases 6–9.

### 3. Runtime support target

Question: Is Bun-only acceptable for MVP, matching current OpenTUI docs, or must the frontend run under Node?

Recommendation: Bun-only MVP, with code avoiding Bun-specific APIs where practical.

Why blocking: affects package scripts, test harness, dependency choices, and distribution.

### 4. Allowed Pi API surface

Question: May the frontend import Pi installed `dist/...` internals when public exports are insufficient?

Recommendation: Avoid internal imports by default. If needed, isolate each internal import behind an adapter and record it as technical debt.

Why blocking: affects ability to reuse Pi theme, built-in tool renderers, and autocomplete helpers.

## Blocking before GA, not before prototype

### 5. Custom editor compatibility and IME/cursor support

Question: What level of `setEditorComponent()` compatibility is required, especially for IME cursor placement?

Recommendation: Default OpenTUI `TextareaRenderable` is GA-supported first. Pi custom editor support should be GA only after cursor marker/manual IME tests pass.

### 6. Terminal baseline

Question: Which terminals are supported for GA?

Candidates:

- Ghostty
- iTerm2
- WezTerm
- Kitty
- macOS Terminal
- VS Code terminal
- Windows Terminal / WSL

Recommendation: Define a smaller baseline for preview and expand after manual testing.

### 7. Theme parity

Question: Must OpenTUI-native components exactly match Pi theme colors/styles, or is token-level approximate mapping acceptable?

Recommendation: Token-level mapping is acceptable for preview. Exact parity should not block MVP.

### 8. Built-in interactive command parity

Question: Which native Pi built-in commands must exist before users can meaningfully dogfood the frontend?

Recommendation minimum:

- `/new`
- `/resume`
- `/fork`
- `/clone`
- `/tree`
- `/model`
- `/reload`
- `/help`

## Non-blocking questions

### 9. Direct core renderables vs React/Solid bindings

Question: Should the app use OpenTUI core renderables directly or a framework binding?

Recommendation: Core renderables directly for MVP. Revisit after shell/component complexity grows.

### 10. `split-footer` support

Question: Should the frontend support both `alternate-screen` and `split-footer`?

Recommendation: `alternate-screen` first. Add `split-footer` only after rich extension UI compatibility is stable.

### 11. OpenTUI-native plugin slots

Question: Should OpenTUI plugin slots become a secondary extension API?

Recommendation: Defer. They are useful for OpenTUI-native frontend plugins but should not compete with Pi extensions initially.

### 12. Image rendering parity

Question: How much of native Pi image rendering should be supported?

Recommendation: Defer advanced image support. Render text fallback first; add OpenTUI image support when common tool/message flows need it.

### 13. Accessibility and reduced motion

Question: What accessibility controls are required?

Recommendation: Add settings for low-motion indicators, high contrast theme mapping, and keyboard-only operation after core behavior is stable.

### 14. Performance target for large transcripts

Question: What transcript size must remain responsive?

Recommendation: Define a benchmark after initial timeline implementation. Start with viewport culling and renderable reuse.

### 15. Desktop notifications

Question: Should `ctx.ui.notify()` trigger terminal desktop notifications or only in-app toasts/status rows?

Recommendation: In-app first; optional `renderer.triggerNotification()` controlled by setting.

## Questions answered by this RFC

### Why not primary RPC?

Answered: RPC cannot serialize arbitrary Pi TUI components and explicitly degrades/no-ops rich TUI methods. It is insufficient for full extension UI compatibility.

### Should existing Pi extension points be preserved?

Answered: Yes. The design centers on `session.bindExtensions({ uiContext, ... })` and implements `ExtensionUIContext`.

### Should OpenTUI primitives back dialogs/timeline/editor?

Answered: Yes. Use OpenTUI-native renderables for the frontend shell and built-in UI, with a compatibility wrapper for Pi TUI components.
