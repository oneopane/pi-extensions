# 05 — Testing, Rollout, and Risks

## Testing strategy

### Static validation

Run after implementation changes:

```bash
bun run typecheck:prompt-workbench
```

Before broader integration or release:

```bash
bun run test:prompt-workbench
```

For cross-package or final local gate if changes unexpectedly cross boundaries:

```bash
bun run typecheck
bun run test
```

### Unit tests

Add focused tests for pure helpers rather than brittle terminal screenshots.

Recommended test areas:

1. **Preview prompt-first behavior**
   - Artifact exists.
   - Final prompt remains the default primary content.
   - Details still contain artifact metadata.

2. **Action labels**
   - `replace-editor` -> Insert.
   - `copy-only` -> Copy.

3. **Option metadata and picker behavior**
   - All enum values match `ImproveOptions` unions.
   - Picker selection applies exact chosen value.
   - Picker cancel leaves state unchanged.

4. **Context preset derivation/application**
   - Raw notes only maps to `contextPolicy: "raw-only"`.
   - Recent conversation maps to session-tail context.
   - Last assistant creates/enables the last-assistant source if absent.
   - Custom preserves manual snippets and advanced settings.

5. **Responsive layout helpers**
   - representative widths select expected layout modes.
   - generated line widths do not exceed requested width for sample content.

6. **Safety boundary**
   - Preserve existing `preview-output.test.ts` no-`sendUserMessage` test.
   - Accept still inserts/copies only `getPromptDraft(state)`, not notes/details.

### Manual validation

Update `packages/prompt-workbench/docs/manual-validation.md` after implementation. New manual checks should include:

1. `/prompt:workbench rough implementation notes` opens multi-panel prepare overlay.
2. `Tab` and `Shift+Tab` move between panels.
3. Arrow keys move within the active panel.
4. Enter on enum setting opens a picker; selecting a value updates the row.
5. Boolean settings toggle clearly.
6. Context presets change the visible context summary and generation behavior.
7. Advanced context knobs remain available.
8. `g` generates from any root panel.
9. Review overlay shows final prompt first.
10. Details action shows artifact diagnostics/details.
11. Insert/Copy label matches final behavior.
12. Accept/Insert does not submit the prompt.
13. Copy action uses clipboard helper.
14. Esc cancels/backtracks correctly from picker/details/root states.
15. Narrow terminal layout remains usable or falls back safely.

### Pilotty/TUI smoke testing

If the implementation changes enough custom TUI behavior to justify a terminal smoke, use existing Pilotty guidance from `TESTING.md` and existing scripts such as:

```bash
scripts/prompt-workbench-pilotty-e2e.sh
```

Keep assertions stable and text-based. Avoid brittle full-screen snapshots.

### Real-model canaries

Do not run real-model canaries by default. Prompt Workbench's manual validation says Codex structured-output canaries are opt-in only and require credentials.

## Rollout plan

### Phase 1 rollout: Review overlay only

Ship final-prompt-first review and Insert/Copy labels first.

Benefits:

- Highest UX improvement.
- Limited scope.
- Lower state-management risk.

Rollback:

- Revert preview overlay rendering changes while leaving generation and accept behavior untouched.

### Phase 2 rollout: Prepare overlay panels

Ship multi-panel prepare overlay while preserving fallback menus and power-user shortcuts.

Benefits:

- Addresses user's main preference.
- Keeps state/update helpers unchanged.

Rollback:

- Restore previous `WorkbenchOverlay.bodyLines()` stacked-card rendering.
- Keep any extracted helper code if harmless or remove in follow-up.

### Phase 3 rollout: Selectors and context presets

Ship direct settings picker and context presets.

Benefits:

- Reduces parameter-selection friction.
- Makes context controls easier to understand.

Rollback:

- Re-enable cycling behavior or hide presets while preserving underlying context source controls.

## Migration plan

No persisted data migration should be required in the recommended first implementation.

Reasons:

- The first design uses existing `WorkbenchState.options` and `contextSources`.
- Context presets can be derived UI state.
- Prompt artifacts, manifests, recipes, target profiles, and exports remain unchanged.

If a future implementation adds persisted context preset state, it should be optional and defaultable from existing `contextPolicy` and `contextSources`.

## Observability and diagnostics

The UI redesign should not add noisy diagnostics. Existing generation diagnostics remain in:

- prompt artifact lint,
- target compatibility,
- generation manifest,
- compact persisted artifact manifest,
- explicit details view.

The review inspector should surface compact status only:

- pass/warn/fail,
- counts,
- target profile,
- context used/omitted.

Errors should continue to use `ctx.ui.notify()` where current code does, especially generation errors and accept/copy warnings.

## Risks

### Risk: multi-panel rendering exceeds terminal width

Evidence: Pi TUI docs require every rendered line to fit the provided width.

Mitigation:

- Centralize width splitting and line fitting.
- Add tests for representative widths.
- Use existing `fitToWidth()`, `wrapPlain()`, and `constrainLines()` patterns.

### Risk: navigation becomes more complex than current shortcuts

Mitigation:

- Keep power-user shortcuts.
- Add clear active panel highlighting.
- Add `?` help.
- Preserve fallback menus.

### Risk: context presets hide important advanced behavior

Mitigation:

- Keep advanced controls visible under presets.
- Do not delete manual snippets or context sources when switching presets.
- Show estimated max context chars.

### Risk: changing preview content breaks tests or accept behavior

Mitigation:

- Preserve `getPromptDraft()` precedence.
- Keep `applyPreviewChoice()` behavior unchanged.
- Add tests that details/notes are not inserted.

### Risk: inline editor remains weak

Mitigation:

- Prefer `ctx.ui.editor()` for substantial source/manual snippet edits when practical.
- Keep inline editor for small notes/numeric fields.
- Consider a later `Focusable` editor/input component if inline editing remains central.

### Risk: terminology shift confuses existing users

Mitigation:

- Use "Recipe" for recipe flows and "Legacy template" only where actual templates are involved.
- Keep internal symbol names unchanged in first implementation if renaming would create churn.
- Update README/manual validation after behavior changes.

### Risk: export/feedback integration expands scope

Mitigation:

- Treat preview-integrated export/feedback as optional later phase.
- Do not duplicate export parser logic inside UI without refactoring.

## Unknowns

1. Exact terminal width breakpoints need validation in a live Pi TUI session.
2. Whether Pi TUI built-in `SettingsList` is worth adopting inside the existing custom frame is uncertain.
3. The best editing model for raw capture/manual snippets needs user testing.
4. Preview export/feedback affordance should be scoped only after the main layout lands.

## Acceptance criteria

### Functional

- `/prompt:workbench` shows a multi-panel prepare overlay when custom UI is available.
- Users can navigate panels with `Tab` / `Shift+Tab` and rows with arrows.
- Users can generate with `g` or the documented primary action.
- Enum settings open a direct picker; they are not limited to Enter-to-cycle.
- Context presets are visible before advanced context knobs.
- Review overlay shows the final prompt as the primary content by default.
- Artifact metadata is available through an inspector/details affordance.
- Insert/Copy label matches `finalPromptBehavior`.
- Existing fallback menus still work when custom overlays fail or are unavailable.

### Safety

- No generated prompt is submitted automatically.
- No `sendUserMessage` path is introduced.
- No downstream tool/PAM invocation is introduced.
- Accept/Insert/Copy uses only the final prompt draft, not artifact details or workbench notes.

### Quality

- Lines do not exceed render width.
- Narrow terminals have a usable single-column layout or safe fallback.
- Existing prompt-workbench tests pass.
- New focused tests cover helpers introduced for layout, picker, context presets, or action labels.

## Implementation agent checklist

Before coding:

- [ ] Read `AGENTS.md` and `packages/prompt-workbench/AGENTS.md`.
- [ ] Read this RFC package.
- [ ] Check worktree status.
- [ ] Confirm no unrelated user edits in target files.

During coding:

- [ ] Preserve `applyFinalPrompt()` behavior.
- [ ] Preserve `getPromptDraft()` precedence unless tests are intentionally updated.
- [ ] Keep `ctx.ui.custom` fallback handling.
- [ ] Use `matchesKey()` / `Key` for keyboard input.
- [ ] Ensure rendered lines fit width.
- [ ] Call `tui.requestRender()` after overlay state changes.
- [ ] Avoid broad changes to generation/export/model code.

After coding:

- [ ] Run `bun run typecheck:prompt-workbench`.
- [ ] Run targeted tests or `bun run test:prompt-workbench`.
- [ ] Update `packages/prompt-workbench/README.md` if user-facing keys/behavior changed.
- [ ] Update `packages/prompt-workbench/docs/manual-validation.md` if manual TUI flow changed.
- [ ] Report skipped tests and risks.
