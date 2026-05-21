# 01 — Context and Existing System

## Confirmed facts

### Repository and package role

- `AGENTS.md` identifies `packages/prompt-workbench` as the package for prompt preparation and artifact generation.
- `AGENTS.md` and `packages/prompt-workbench/AGENTS.md` both state that Prompt Workbench must not submit prompts, invoke downstream tools, or invoke PAM.
- `packages/prompt-workbench/AGENTS.md` states that recipes are primary, legacy templates are compatibility only, and preview accept means insert/copy/explicit action rather than submit.

### Command flow

`packages/prompt-workbench/index.ts` wires the current UX:

- `runImprove()` waits for idle, resolves capture, creates a recipe workbench state from `GENERIC_PROMPT_IMPROVEMENT_RECIPE`, calls `configureWorkbench()`, then `generateAndPreview()`.
- `runWorkbench()` is similar but uses the default workbench title/config.
- `runRecipeCommand()` resolves capture and calls `generateAndPreview()` directly for recipe-generated commands.
- `generateAndPreview()` uses `generateAndShowPreviewInOverlay()` when `ctx.ui.custom` is available and falls back to `showPreview()` otherwise.
- `generateIntoState()` builds context, validates the compiler prompt, streams partial output into state, normalizes a `PromptArtifact`, persists compact manifest metadata, and updates the draft.
- `runExport()` and related export helpers send inert messages with `triggerTurn: false` and write artifact/Markdown/spec outputs.
- `runFeedback()` records compact metadata using feedback helpers.

### Workbench state

`packages/prompt-workbench/types.ts` defines the key UI state:

- `WorkbenchState.rawCapture`
- `WorkbenchState.template` / `templateId`
- `WorkbenchState.recipe` / `recipeId`
- `WorkbenchState.options`
- `WorkbenchState.contextSources`
- `WorkbenchState.correctionNotes`
- `WorkbenchState.currentDraft`
- `WorkbenchState.promptArtifact`
- `WorkbenchState.contextBundle`

`packages/prompt-workbench/state.ts` exposes mutation helpers already used by UI code:

- `updateRawCapture()`
- `updateOptions()`
- `updateContextSources()`
- `replaceCorrectionNotes()`
- `addCorrectionNote()`
- `updateTemplate()` / `updateRecipe()`
- `updateDraft()`

### Current custom overlay implementation

`packages/prompt-workbench/ui/overlay-components.ts` contains most custom TUI implementation:

- `OverlayBase<Result>` handles the frame, scroll state, viewport height, rendering fallback, wheel/arrow/Page/Home/End/Esc input, and line fitting.
- `PreviewOverlay` renders Markdown for the preview and maps keys to `accept`, `edit`, `regenerate`, `correction`, `template`, `options`, `copy`, and `sections`.
- `GeneratingPreviewOverlay` extends `PreviewOverlay` with `generating`, `ready`, and `error` states.
- `WorkbenchOverlay` renders the pre-generation workbench and submodes: `main`, `templates`, `options`, and `context`.
- `InlineEditorState` and `handleInlineEditorInput()` implement a simple in-overlay text editor for raw capture, notes, numbers, and manual snippets.

### Current pre-generation UI

`WorkbenchOverlay.bodyLines()` currently renders a single scrollable stacked-card body:

- raw capture card,
- prompt shape card,
- options card,
- context card,
- correction notes card.

`WorkbenchOverlay.footerLines()` exposes dense single-key controls:

- `Enter/g` generate,
- `r` raw,
- `p/t` prompt shape if templates exist,
- `o` options,
- `c/x` context,
- `a/n` notes,
- scroll keys,
- `Esc` cancel.

The fallback path in `packages/prompt-workbench/ui/workbench-overlay.ts` builds similar choices through `ctx.ui.select()` and calls `ctx.ui.editor()`, `editOptionsPanel()`, `editContextPicker()`, or `pickTemplate()`.

### Current options UI

`packages/prompt-workbench/ui/overlay-components.ts` defines `OPTION_ROWS`, including:

- output structure,
- verbosity,
- tone,
- assumptions,
- questions,
- acceptance criteria,
- context policy,
- final behavior,
- preserve user voice,
- resolve contradictions,
- latest note wins.

In the custom overlay, `WorkbenchOverlay.optionRows()` toggles booleans and cycles enum values on Enter. The detail text explicitly says `Enter cycles: ...`.

The fallback `packages/prompt-workbench/ui/options-panel.ts` uses `ctx.ui.select()` to choose a row, then a helper `pick()` to show direct value choices for enum values. This fallback is clearer than the custom overlay's Enter-to-cycle behavior.

### Current context UI

`packages/prompt-workbench/ui/context-picker.ts` and `WorkbenchOverlay.contextRows()` expose:

- session tail enabled/disabled,
- session max messages,
- session max chars,
- include tool-call summaries,
- last assistant message enabled/disabled,
- last assistant max chars,
- add manual snippet,
- toggle manual snippets.

`packages/prompt-workbench/context.ts` defines:

- `defaultContextSources()` with enabled `session-tail`, 20 messages, 25,000 chars, tool calls on.
- `describeContextSources()` for summary strings.
- `estimateContextChars()`.
- `buildContextBundle()` with a total budget of 60,000 chars and context source trust/privacy metadata.

### Current preview UI

`packages/prompt-workbench/ui/preview-overlay.ts` defines:

- `getPromptDraft()` chooses `state.promptArtifact.renderedPrompt.text` first, then parsed artifact prompt, parsed improved prompt, or current draft.
- `artifactReviewText()` builds a long artifact review including objective, deliverable, assumptions, ambiguities, open questions, acceptance criteria, verification, context evidence, omitted context, context claims, lint, target compatibility, provenance, and final prompt.
- `getPreviewText()` returns `artifactReview || prompt`, which means artifact internals become the primary preview when a prompt artifact exists.
- `applyPreviewChoice()` handles accept/edit/regenerate/template/options/correction/copy/sections.
- `showPreview()` uses a custom overlay when possible and otherwise falls back to `ctx.ui.select()`.

### Accept/copy safety

`packages/prompt-workbench/editor-actions.ts` defines:

- `applyFinalPrompt()` copies if `options.finalPromptBehavior === "copy-only"`.
- Otherwise it calls `ctx.ui.setEditorText(text)` and notifies that the prompt was inserted but not submitted.
- `copyToClipboard()` imports Pi's clipboard helper.

`packages/prompt-workbench/test/preview-output.test.ts` verifies:

- prompt draft is separated from preview notes,
- rendered artifact prompt wins over raw model output,
- accepting inserts only the improved prompt by default,
- no non-test TypeScript file under prompt-workbench contains `sendUserMessage`.

### Pi TUI constraints and opportunities

`/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/tui.md` confirms:

- custom components implement `render(width)`, optional `handleInput(data)`, optional `wantsKeyRelease`, and `invalidate()`.
- rendered lines must not exceed the provided width.
- overlays are supported through `ctx.ui.custom(..., { overlay: true, overlayOptions })`.
- overlay options support width percentages, min widths, max heights, anchors, margins, offsets, and visibility functions.
- custom input components that display cursors should implement `Focusable` for IME correctness.
- `matchesKey()` and `Key` should be used for keyboard handling.
- existing reusable components include `SelectList`, `SettingsList`, `Container`, `Text`, `Markdown`, and others.
- docs recommend using existing components such as `SelectList` and `SettingsList` where possible instead of rebuilding everything.

Example references read:

- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/overlay-qa-tests.ts` demonstrates overlay anchors, responsive sidepanels, stacking, passive overlays, focus, and streaming input panels.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/tools.ts` demonstrates `SettingsList` for settings/toggles.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/preset.ts` demonstrates `SelectList` for picker-style selection.

## Inferred UX issues

1. The current custom workbench overlay is visually single-column even in wide terminals.
2. The main screen asks users to scan multiple equally weighted cards instead of showing a clear primary work area and secondary inspectors.
3. The custom options submode is less usable than the fallback because it cycles values rather than opening a direct picker.
4. Context controls are accurate but implementation-first; users likely want intent choices before max-message/max-char knobs.
5. Preview shows artifact internals before the final prompt when a normalized artifact exists.
6. Footer shortcuts are dense and rely on memorization.
7. `Accept` is accurate from an implementation standpoint but ambiguous from a UX standpoint; the actual effect is Insert or Copy.

## Assumptions

- Multi-panel rendering can be implemented within the current custom overlay approach by replacing or refactoring `WorkbenchOverlay.bodyLines()` and `PreviewOverlay.bodyLines()`.
- The existing fallback menu flows should remain and can be improved independently.
- A direct picker for enum settings can reuse `SelectList` or a lightweight custom row list while preserving `updateOptions()`.
- A context preset is a UI abstraction over existing `ImproveOptions.contextPolicy` and `ContextSource[]`; it should not require changing context bundle semantics.

## Open questions

### Blocking

None for the design. Code verification supports the handoff.

### Non-blocking

1. Should preview-integrated export and feedback be part of the first implementation or a later phase?
2. Should rich raw-capture editing stay inline, use `ctx.ui.editor()`, or implement a proper `Focusable` child editor?
3. What exact terminal width thresholds should choose three-panel, two-panel, and single-column layouts?
4. Should recipe/template terminology be changed in UI text in the same phase as the layout redesign?
