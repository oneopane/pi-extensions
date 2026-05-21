# 02 — Proposed Architecture

## Design goals

1. Make Prompt Workbench feel like a compact terminal workbench/IDE rather than a stack of menus.
2. Keep the most important content visible: source before generation, final prompt after generation.
3. Make parameter selection direct, comparable, and reversible.
4. Let users choose context by intent first and tune advanced details second.
5. Preserve all preparation-only safety guarantees.
6. Reuse existing state helpers and Pi TUI patterns where possible.
7. Degrade gracefully on narrow terminals and when `ctx.ui.custom` is unavailable.

## Core proposal

Introduce two multi-panel overlay experiences:

- **Prepare overlay**: source, recipe/output settings, context, and revision notes visible in one workspace.
- **Review overlay**: final prompt primary, artifact/diagnostics inspector secondary, details view optional.

The implementation should still return the existing high-level action types to `configureWorkbench()` and `generateAndShowPreviewInOverlay()` initially, so command flow remains stable.

## Prepare overlay

### Wide layout

For terminals wide enough for three panels, render:

```text
┌ Prompt Workbench ─────────────────────────────────────────────────────────┐
│ Recipe: Generic prompt improvement        Target: generic.prompt.v1       │
├──────────────────────────────┬──────────────────────────────┬────────────┤
│ SOURCE                       │ OUTPUT SETTINGS              │ CONTEXT    │
│ rough notes preview...       │ Output shape     structured  │ ✓ Raw notes│
│                              │ Verbosity        balanced    │ ✓ Session  │
│ [e] Edit source              │ Tone             direct      │ ☐ Assistant│
│                              │ Questions        max-3       │ + Snippet  │
│                              │ Final action     insert      │ Est: 25k   │
├──────────────────────────────┴──────────────────────────────┴────────────┤
│ REVISION NOTES                                                            │
│ No notes yet.                                                             │
├───────────────────────────────────────────────────────────────────────────┤
│ [Tab] panel  [↑↓] row  [Enter] edit/select  [g] generate  [?] help  [Esc] │
└───────────────────────────────────────────────────────────────────────────┘
```

### Panels

#### Source panel

Purpose: show the raw capture summary and entry point for editing.

Rows/actions:

- `Edit source` -> preferably `ctx.ui.editor()` for substantial editing, or existing inline editor as phase-one compatibility.
- `Capture source` -> read-only metadata from `state.captureSource`.
- `Chars` -> raw character count.

#### Output settings panel

Purpose: expose configurable prompt-shaping parameters with direct selection.

Rows:

- Recipe / output shape display.
- Output structure.
- Verbosity.
- Tone.
- Questions.
- Assumptions.
- Acceptance criteria.
- Final action.
- Preserve user voice.
- Resolve contradictions.
- Latest note wins.

Enum rows should open a picker instead of cycling blindly:

```text
Verbosity
  concise
✓ balanced
  detailed
```

Boolean rows can toggle on Enter.

#### Context panel

Purpose: make context selection intent-first.

Top-level presets:

```text
Context mode
✓ Raw notes only
  Raw notes + recent conversation
  Raw notes + last assistant response
  Custom
```

Advanced details remain visible/editable below the preset section:

```text
Advanced
Session tail          on
Session messages      20
Session chars         25000
Tool summaries        on
Last assistant        off
Manual snippets       0
Estimated max         25000 chars
```

Mapping should be explicit:

- `Raw notes only`: `options.contextPolicy = "raw-only"`; context sources can remain stored but disabled/ignored by generation.
- `Raw notes + recent conversation`: `options.contextPolicy = "raw-plus-session-tail"`; enable session-tail source.
- `Raw notes + last assistant response`: `options.contextPolicy = "custom"`; enable last-assistant-message source and optionally disable session-tail depending on implementation choice documented in UI.
- `Custom`: `options.contextPolicy = "custom"`; use current `contextSources` toggles as configured.

The initial implementation can avoid introducing a new persisted enum by deriving the selected preset from `ImproveOptions.contextPolicy` and enabled `ContextSource[]`.

#### Revision notes panel/area

Purpose: show latest-wins corrections without making them compete with source/settings/context.

Rows/actions:

- Add note.
- Edit notes.
- Clear notes, optional later.
- Display count and summaries.

### Navigation model

- `Tab` / `Shift+Tab`: change active panel.
- `↑` / `↓`: move active row in current panel.
- `Enter`: activate row.
- `g`: generate.
- `?`: help overlay or help mode.
- `Esc`: back from picker/submode; cancel from root.
- Existing power-user keys (`r`, `o`, `x`, `n`) can remain as shortcuts but should not be the only discoverable path.

## Review overlay

### Wide layout

```text
┌ Prompt Workbench: Review ─────────────────────────────────────────────────┐
│ Ready · Lint: pass · Target: generic.prompt.v1 · Final: insert            │
├────────────────────────────────────────────┬──────────────────────────────┤
│ FINAL PROMPT                               │ INSPECTOR                    │
│                                            │ Objective: present           │
│ # Improved prompt                          │ Ambiguities: 1 warning       │
│ ...                                        │ Questions: 2                 │
│                                            │ Context: 3 used / 1 omitted  │
│                                            │ Artifact: pw-...             │
│                                            │                              │
│                                            │ [d] Details                  │
├────────────────────────────────────────────┴──────────────────────────────┤
│ [Enter] Insert  [c] Copy  [e] Edit  [a] Add note  [r] Regenerate  [Esc]   │
└───────────────────────────────────────────────────────────────────────────┘
```

### Primary panel

The final prompt should be the main content by default. This means the preview overlay should render `getPromptDraft(state)` in the main panel, not the full `artifactReviewText(state)` body.

### Inspector panel

Summarize artifact status without overwhelming the user:

- lint status,
- target compatibility status,
- target profile id,
- objective presence/summary,
- blocking ambiguities count,
- open questions count,
- acceptance criteria count,
- verification count,
- context sources used/omitted,
- artifact id/hash summary.

Use warning/error colors for failing lint or blocking ambiguity.

### Details mode

A details mode should expose current `artifactReviewText()` information without making it the default. It can be:

1. a full-screen scrollable details body inside the same overlay,
2. a right-panel drilldown with selectable detail sections,
3. or a modal picker/details submode.

Phase one can reuse `artifactReviewText()` as the details body behind `d` to minimize risk.

### Action labels

The primary action should match `state.options.finalPromptBehavior`:

- `replace-editor` -> `[Enter] Insert` or `Insert into editor`.
- `copy-only` -> `[Enter] Copy` or `Copy to clipboard`.

Avoid generic `Accept` in visible UI except in internal action names and compatibility tests.

## Responsive layout

Recommended breakpoints:

- **>= 120 columns**: three-panel prepare, prompt + inspector review.
- **90–119 columns**: two-column layout; combine context and notes under a right-side inspector/settings column.
- **64–89 columns**: single-column panel focus layout with `Tab` moving between logical panels and a compact status header.
- **< 64 columns**: rely on existing custom overlay min width behavior or fallback menus.

These thresholds should be validated against Pi overlay width settings currently using `minWidth: 64` in `showPreviewOverlay()` and `showWorkbenchOverlay()`.

## Rendering architecture

### New internal UI model

Introduce internal view-model helpers in or near `overlay-components.ts`:

- `PanelId`: `source | settings | context | notes | prompt | inspector | details`.
- `PanelRow`: label, value, detail, kind, enabled, action.
- `SelectionState`: active panel, selected row per panel, active picker if any.
- `ContextPreset`: derived UI state, not necessarily persisted.

This makes rendering and keyboard handling less coupled to direct string generation.

### Layout helpers

Add helpers for:

- splitting widths into columns,
- drawing panel borders or lightweight separators,
- clipping/wrapping panel content independently,
- rendering active panel highlighting,
- rendering row labels/values consistently,
- rendering compact status badges.

The existing functions `fitToWidth()`, `wrapPlain()`, `constrainLines()`, `fg()`, and `bold()` can remain useful.

### Picker model

For direct enum selection, either:

1. use Pi TUI `SelectList` in a subcomponent/submode, or
2. implement a small inline picker using existing row rendering.

Recommendation: implement a small local picker first because `WorkbenchOverlay` already has an action loop and can avoid a larger component tree rewrite. Use `SelectList` as an inspiration and keep future migration possible.

A picker should support:

- `↑↓` navigate,
- `Enter` select,
- `Esc` close without change,
- current value marked with `✓`,
- optional descriptions for values.

### Focus and editing

The current inline editor does not implement `Focusable` and only appends/deletes from the end. For phase one:

- keep inline editor for correction-note quick entry and numeric fields,
- prefer `ctx.ui.editor()` for raw capture and substantial manual snippets from fallback or from overlay actions if plumbing allows,
- document a later enhancement to implement a proper focusable inline editor using Pi TUI `Input`/`Editor` patterns.

## Fallback behavior

Custom overlay redesign should not remove menu fallbacks:

- `configureWorkbench()` should continue to catch custom overlay errors and use `ctx.ui.select()`.
- `showPreview()` should continue to catch preview overlay errors and use `ctx.ui.select()`.

However, fallback labels should be updated for clarity:

- `Accept` -> `Insert into editor` or `Copy to clipboard` depending on final behavior.
- `Options` -> `Output settings`.
- `Correction notes` -> `Revision notes` if terminology is changed.

## Alternatives considered

### Alternative A: Small copy/layout tweaks only

Rejected because it does not address the user's explicit desire for a multi-panel interface and cleaner parameter selection.

### Alternative B: Replace all UI with Pi TUI built-in components immediately

Not recommended for first implementation. `SettingsList` and `SelectList` are useful patterns, but the current overlay already has custom frame, streaming preview, and workbench state integration. A full rewrite increases risk.

### Alternative C: Keep artifact review as the main preview

Rejected because it optimizes for debugging rather than the common user task: review the generated prompt.

### Alternative D: Add new persisted context preset type immediately

Not recommended for first implementation. Presets can be derived from existing `ImproveOptions.contextPolicy` and `ContextSource[]`; adding persistence surface area can wait until UX proves stable.

## Tradeoffs

- Multi-panel rendering is more complex than stacked cards, but the complexity can be isolated in layout helpers and panel row view models.
- Direct pickers take one extra Enter compared with cycling, but they are clearer, reversible, and more visually polished.
- Keeping fallback menus means two UI paths need wording alignment, but this preserves robustness.
- Using `ctx.ui.editor()` for substantial edits may temporarily leave the overlay, but it avoids shipping a weak custom text editor as a core experience.
