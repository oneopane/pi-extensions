# 04 — Implementation Plan

This plan is intentionally atomic and dependency-aware. It is suitable for autonomous or semi-autonomous coding agents. Do not change the preparation-only boundary at any step.

## Phase 0 — Baseline and guardrails

### Step 0.1 — Confirm clean scope

- Inspect `jj status` or `git status --short`.
- Confirm no unrelated user changes in files to be edited.
- Do not commit unless asked.

Validation: status command only.

### Step 0.2 — Run targeted baseline tests

Recommended before implementation:

```bash
bun run typecheck:prompt-workbench
bun run test:prompt-workbench
```

If time is constrained, at least run the relevant preview/UI model tests after changes.

## Phase 1 — Extract UI view models and labels

Goal: prepare the existing overlay code for multi-panel rendering without changing behavior.

### Step 1.1 — Extract option metadata

Create or refactor a local metadata structure for options currently duplicated in `OPTION_ROWS` and fallback picker logic.

Possible location:

- `packages/prompt-workbench/ui/overlay-components.ts` initially, or
- new `packages/prompt-workbench/ui/option-model.ts` if reuse with fallback is desired.

Requirements:

- Include label, key, kind, values for enum options, and optional descriptions.
- Preserve exact existing value unions from `ImproveOptions`.

Validation:

- Typecheck.
- Unit test metadata if moved to a separately exported helper.

### Step 1.2 — Add action label helper

Add helper such as:

```ts
function finalActionLabel(options: ImproveOptions): "Insert" | "Copy";
function finalActionDescription(options: ImproveOptions): string;
```

Use `replace-editor` -> Insert, `copy-only` -> Copy.

Requirements:

- Do not change `applyFinalPrompt()` behavior.
- Use labels in custom preview footer and fallback preview select labels.

Validation:

- Add or update tests around fallback labels if helper is exported.

### Step 1.3 — Extract artifact inspector summary

In `packages/prompt-workbench/ui/preview-overlay.ts`, add a view-model helper, for example:

```ts
type PreviewInspectorSummary = {
  lintStatus: string;
  targetStatus: string;
  targetProfileId?: string;
  objective?: string;
  ambiguityCount: number;
  blockingAmbiguityCount: number;
  openQuestionCount: number;
  contextUsedCount: number;
  contextOmittedCount: number;
  artifactId?: string;
};
```

Requirements:

- Use only `WorkbenchState` fields already populated by generation.
- Treat missing artifact as a valid state.
- Keep `artifactReviewText()` available for details mode.

Validation:

- Add narrow unit tests if exported.

## Phase 2 — Review overlay final-prompt-first

Goal: deliver the highest-value UX improvement first.

### Step 2.1 — Change custom preview overlay inputs

Change `showPreviewOverlay()` and `showGeneratingPreviewOverlay()` to accept a richer config instead of only `draft` and `templateLabel`, for example:

```ts
type PreviewOverlayConfig = {
  promptText: string | (() => string);
  detailsText?: string | (() => string);
  inspector?: PreviewInspectorSummary | (() => PreviewInspectorSummary);
  templateLabel: string | (() => string);
  finalActionLabel: string | (() => string);
};
```

Requirements:

- Preserve existing return type `PreviewOverlayResult` unless adding export/feedback in a later phase.
- Keep generating overlay streaming by accepting functions for prompt text/inspector.

Validation:

- Typecheck.

### Step 2.2 — Implement two-panel review rendering

Update `PreviewOverlay.bodyLines()` to render:

- final prompt panel as primary content,
- inspector panel when width allows,
- single-column mode when narrow,
- details mode when user presses `d`.

Requirements:

- Default view must show `getPromptDraft(state)` first.
- Details view can reuse existing `artifactReviewText()`.
- Lines must be clipped/wrapped to width.
- Existing scroll keys must keep working.

Validation:

- Unit tests for helper output ordering if feasible.
- Manual smoke in Pi for generated prompt preview.

### Step 2.3 — Update preview actions and footer

- Replace visible `accept` wording with Insert/Copy.
- Add `d` details action.
- Keep `e`, `r`, `a`, `p`, `o`, `c`, `s`, `Esc`.
- If `copy-only`, avoid showing both Enter Copy and `c` Copy as ambiguous; either keep `c` as Copy too or label it secondary.

Validation:

- Existing tests for accept behavior continue to pass.
- No code path calls `sendUserMessage`.

## Phase 3 — Prepare overlay multi-panel layout

Goal: replace stacked cards with source/settings/context/notes workbench.

### Step 3.1 — Add panel navigation state

In `WorkbenchOverlay`, add:

- active panel id,
- selected row by panel,
- optional picker state,
- optional help/details state.

Requirements:

- `Tab` and `Shift+Tab` cycle panels.
- `↑↓` navigate rows in active panel.
- Existing power shortcuts continue to work.
- `g` generates from any root panel.
- `Esc` cancels from root, backs out from submode/picker.

Validation:

- Add unit tests for pure navigation reducer if extracted.
- Manual smoke for Tab/arrow/Enter behavior.

### Step 3.2 — Implement panel row models

Create methods/helpers to derive row lists:

- source rows,
- settings rows,
- context rows,
- revision note rows.

Rows should contain labels, values, details, enabled/disabled state, and actions.

Requirements:

- Settings rows use option metadata.
- Context rows include presets plus advanced controls.
- Revision notes show count and summaries.

Validation:

- Unit tests for row derivation if helpers are exported.

### Step 3.3 — Implement responsive prepare rendering

Replace `WorkbenchOverlay.bodyLines()` main mode rendering with responsive panels:

- three-column when wide,
- two-column when medium,
- single-column focused-panel view when narrow.

Requirements:

- Continue to render templates/options/context submodes until replaced, or migrate each into panel/picker model incrementally.
- Show header with recipe/template label and target profile if available.
- Show footer with concise navigation help.

Validation:

- Unit tests for layout mode selection.
- Manual smoke at representative widths if possible.

## Phase 4 — Cleaner parameter selection

Goal: remove Enter-to-cycle as primary settings UX.

### Step 4.1 — Add enum picker submode

When an enum option row is activated:

- show all values,
- mark current value,
- let arrows move selection,
- Enter applies selected value with `updateOptions()`.

Requirements:

- `Esc` returns without change.
- Booleans remain single-key/Enter toggles.
- Notify only if useful; avoid noisy notifications for every row movement.

Validation:

- Test picker state transitions if extracted.
- Manual smoke for each enum option.

### Step 4.2 — Align fallback option labels

Update `editOptionsPanel()` title/labels if terminology changes.

Requirements:

- Keep direct `pick()` fallback behavior.
- Do not remove fallback.

Validation:

- Existing tests/typecheck.

## Phase 5 — Context presets

Goal: intent-first context controls.

### Step 5.1 — Implement preset derivation

Add helper to derive selected context preset from `state.options.contextPolicy` and `state.contextSources`.

Suggested presets:

- raw-only,
- session-tail,
- last-assistant,
- custom.

Requirements:

- Missing last assistant source can be created on selection, as current context UI already does.
- Advanced manual changes should move derived mode to custom if no simple preset matches.

Validation:

- Unit tests for derivation from representative states.

### Step 5.2 — Implement preset application

Add helper that applies preset by calling or preparing arguments for:

- `updateOptions(state, { contextPolicy: ... })`,
- `updateContextSources(state, ...)`.

Requirements:

- Preserve manual snippets.
- Avoid destructive deletion of context sources.
- Clearly document whether selecting last-assistant disables or keeps session-tail.

Validation:

- Unit tests for no source loss.
- Manual smoke with generation to confirm `generateIntoState()` uses expected context.

### Step 5.3 — Update fallback context picker

Add preset choices at top of `editContextPicker()` or keep it as an advanced fallback with clearer grouping.

Requirements:

- Preserve current advanced controls.

Validation:

- Manual smoke.

## Phase 6 — Optional post-generation actions

This phase is optional for the first release.

### Step 6.1 — Preview export entry point

Add preview action `x` for export only if a clean design exists for invoking existing export behavior without duplicating parsing logic.

Options:

- open a menu that explains `/prompt:export` and copies/inserts command text,
- or refactor `runExport()` internals so UI can call an explicit inert export flow.

Requirement: exporting remains inert and `triggerTurn: false`.

### Step 6.2 — Preview feedback entry point

Add preview action `f` only if it can reuse `createPromptWorkbenchFeedback()` / `persistPromptWorkbenchFeedback()` safely.

Requirement: default feedback remains compact metadata.

## Phase 7 — Documentation updates after implementation

- Update `packages/prompt-workbench/README.md` Interactive UI section.
- Update `packages/prompt-workbench/docs/manual-validation.md` Workbench and Preview sections.
- Add any new design notes if implementation deviates from this RFC.

## Recommended PR/changeset slicing

1. Review overlay final-prompt-first and labels.
2. Prepare overlay panel scaffolding with old actions preserved.
3. Enum picker and option metadata cleanup.
4. Context presets.
5. Documentation/manual validation updates.
6. Optional export/feedback integration.

Each slice should pass `bun run typecheck:prompt-workbench` and relevant prompt-workbench tests.
