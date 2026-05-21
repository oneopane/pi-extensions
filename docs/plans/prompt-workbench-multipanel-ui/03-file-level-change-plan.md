# 03 — File-Level Change Plan

## Primary files

### `packages/prompt-workbench/ui/overlay-components.ts`

Current relevant symbols:

- `PreviewOverlayAction`
- `PreviewOverlayResult`
- `WorkbenchOverlayAction`
- `OverlayBase<Result>`
- `PreviewOverlay`
- `GeneratingPreviewOverlay`
- `WorkbenchOverlay`
- `OPTION_ROWS`
- `InlineEditorState`
- `handleInlineEditorInput()`
- `showPreviewOverlay()`
- `showGeneratingPreviewOverlay()`
- `showWorkbenchOverlay()`

Expected changes:

1. Extend or refactor the overlay state model:
   - add active panel tracking,
   - add selected row per panel,
   - add picker/details submodes,
   - support `Tab` / `Shift+Tab` navigation.

2. Replace `WorkbenchOverlay.bodyLines()` stacked cards with responsive panel rendering:
   - source panel,
   - output settings panel,
   - context panel,
   - revision notes area.

3. Replace `WorkbenchOverlay.optionRows()` enum cycling with direct picker behavior:
   - booleans still toggle,
   - enum rows open a picker with all values and current selection.

4. Add context preset rows to `WorkbenchOverlay.contextRows()` or a new context panel model:
   - raw notes only,
   - raw notes + recent conversation,
   - raw notes + last assistant response,
   - custom.

5. Refactor `PreviewOverlay.bodyLines()` to render final prompt first and inspector second.

6. Add a details mode/action for artifact review:
   - `d` can show artifact details.
   - Initial implementation may reuse `artifactReviewText()` or a new details renderer passed in from `preview-overlay.ts`.

7. Update `PreviewOverlay.footerLines()` labels:
   - visible primary action should say Insert or Copy based on final behavior.
   - This may require passing action label/options into `showPreviewOverlay()`.

8. Preserve `GeneratingPreviewOverlay` streaming behavior:
   - during generation, prompt panel may show streaming draft,
   - inspector can show `Generating...`, recipe/target, and disabled actions,
   - error state remains retryable with `r`.

9. Add responsive layout helpers:
   - width split functions,
   - panel rendering helpers,
   - active panel header/selection rendering,
   - compact single-column renderer.

10. Keep line-width safety:
   - every rendered line must be clipped/wrapped to `width`, per Pi TUI docs.

### `packages/prompt-workbench/ui/preview-overlay.ts`

Current relevant symbols:

- `PreviewAction`
- `getPromptDraft()`
- `artifactReviewText()`
- `getPreviewText()`
- `applyPreviewChoice()`
- `showPreview()`
- `generateAndShowPreviewInOverlay()`

Expected changes:

1. Split preview content concepts:
   - `getPromptDraft(state)` remains the source of final prompt text.
   - Add exported or local `getArtifactDetailsText(state)` if `artifactReviewText()` needs to be passed to overlay.
   - Add `getPreviewInspector(state)` or a view-model helper summarizing lint, target compatibility, context, and artifact counts.

2. Change default custom overlay call:
   - pass final prompt and inspector/details data separately, instead of passing `getPreviewText(state)` as a single Markdown string.

3. Keep fallback menu safe:
   - if custom overlay unavailable, `ctx.ui.select()` can still show choices.
   - Update fallback label from `Accept` to `Insert`/`Copy` based on `state.options.finalPromptBehavior`.

4. Keep acceptance behavior unchanged:
   - `applyPreviewChoice()` should still call `applyFinalPrompt(ctx, draft, state.options)`.
   - Do not introduce any submit/execute path.

5. Optional later phase:
   - add `export` and `feedback` preview actions. If added, this file will need to return richer actions to `index.ts` or call existing helper flows through an explicit inert path.

### `packages/prompt-workbench/ui/workbench-overlay.ts`

Current relevant symbol:

- `configureWorkbench()`

Expected changes:

1. Continue to call `showWorkbenchOverlay()` when custom UI exists.
2. Preserve fallback behavior on overlay errors.
3. Update fallback menu labels for terminology consistency:
   - `Options` -> `Output settings`, if adopted.
   - `Correction notes` -> `Revision notes`, if adopted.
   - `Generate with ...` remains acceptable.
4. If the custom overlay returns more granular actions later, map them to existing state update helpers here.

### `packages/prompt-workbench/ui/options-panel.ts`

Current relevant symbols:

- `pick()`
- `editOptionsPanel()`

Expected changes:

1. Keep fallback option picker, as it already supports direct enum selection.
2. Consider renaming UI title from `Prompt options` to `Output settings`.
3. Add descriptions only if supported by `ctx.ui.select()` UX; not required for phase one.
4. Ensure enum values remain synchronized with `OPTION_ROWS` or move shared option metadata to a common file.

### `packages/prompt-workbench/ui/context-picker.ts`

Current relevant symbol:

- `editContextPicker()`

Expected changes:

1. Add fallback context presets or at least group existing controls under intent-first labels.
2. Keep advanced knobs available.
3. Preserve manual snippet add/toggle behavior.
4. Consider factoring context preset logic into a shared helper used by both fallback and custom overlay.

### `packages/prompt-workbench/types.ts`

Current relevant types:

- `ImproveOptions`
- `ContextPolicy`
- `ContextSource`
- `WorkbenchState`

Expected changes:

- Prefer no type changes in phase one.
- If context presets become persisted state later, add a UI-level type cautiously. Do not change generation semantics unless necessary.

### `packages/prompt-workbench/state.ts`

Current relevant helpers:

- `updateOptions()`
- `updateContextSources()`
- `updateRawCapture()`
- `replaceCorrectionNotes()`

Expected changes:

- Likely no required changes in phase one.
- Optional helper could apply context presets atomically, but this can also live in UI code initially.

### `packages/prompt-workbench/context.ts`

Current relevant helpers:

- `defaultContextSources()`
- `describeContextSources()`
- `estimateContextChars()`

Expected changes:

- Likely no generation changes.
- Optional UI helper could produce a shorter context summary for the inspector/context panel.

### `packages/prompt-workbench/editor-actions.ts`

Current relevant symbols:

- `applyFinalPrompt()`
- `copyToClipboard()`

Expected changes:

- No behavioral change required.
- UI should derive labels from `ImproveOptions.finalPromptBehavior` to describe what `applyFinalPrompt()` will do.

## Test files

### `packages/prompt-workbench/test/preview-output.test.ts`

Current coverage:

- prompt draft vs preview notes,
- artifact prompt precedence,
- accept inserts only the improved prompt,
- no `sendUserMessage`.

Expected updates/additions:

1. Add test that preview default text/order exposes final prompt first when artifact exists, if helper functions are changed to support that.
2. Keep `getPromptDraft()` precedence unchanged.
3. Add tests for Insert/Copy label helper if extracted.
4. Keep no-`sendUserMessage` assertion.

### New targeted tests

Potential new test file:

- `packages/prompt-workbench/test/multipanel-ui-model.test.ts`

Suggested coverage:

- option row metadata matches `ImproveOptions` values,
- enum picker selects explicit value rather than cycling,
- context preset application maps to expected `contextPolicy` and `ContextSource[]`,
- responsive layout helper chooses expected layout mode for representative widths,
- inspector summary counts lint, ambiguity, questions, context sources correctly.

## Documentation files

### `packages/prompt-workbench/README.md`

Expected changes after implementation, not during this RFC unless requested:

- Update Interactive UI section with multi-panel controls.
- Clarify Insert/Copy labels.
- Describe context presets.

### `packages/prompt-workbench/docs/manual-validation.md`

Expected changes after implementation:

- Update Workbench manual validation to check multi-panel layout and Tab navigation.
- Update Preview actions to check final prompt first and details inspector.
- Add context preset validation.

## Probably unchanged files

- `packages/prompt-workbench/model.ts`
- `packages/prompt-workbench/artifact-flow.ts`
- `packages/prompt-workbench/prompt-builder.ts`
- `packages/prompt-workbench/persistence.ts`
- `packages/prompt-workbench/recipe-loader.ts`
- `packages/prompt-workbench/recipe-commands.ts`
- `packages/prompt-workbench/context-export-*`

These areas should not need changes unless preview-integrated export/feedback is expanded beyond simple UI links.

## External API dependencies

- `@earendil-works/pi-tui`:
  - `Component`, `TUI`, `Markdown`, `Key`, `matchesKey`, `visibleWidth`, `truncateToWidth`, `wrapTextWithAnsi` already used.
  - Potential future use: `SelectList`, `SettingsList`, `Container`, `Text`, `Focusable`, `CURSOR_MARKER`.
- `@earendil-works/pi-coding-agent`:
  - `ctx.ui.custom()` overlay API,
  - `ctx.ui.select()`, `ctx.ui.editor()`, `ctx.ui.input()` fallback APIs,
  - theme helpers and possible `DynamicBorder` / settings list themes if adopted.
