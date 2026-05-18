# Full Prompt Workbench Implementation

Implement `agent/extensions/prompt-workbench/` according to `docs/plans/full-design-and-implementation-plan.md`.

Important repository-path note: this loop is being started from `agent/extensions/prompt-workbench/`, and the old voice clarify extension is in the parent directory at `../voice-clarify.ts`. The life-improvements extension is also in the parent directory at `../life-improvements.ts`.

## Goals
- Replace the old voice clarify extension with the new prompt workbench extension.
- Implement free-form capture → template-driven model improvement → preview/edit/refine → insert/copy workflow.
- Use data-first Markdown templates with frontmatter and override loading.
- Register new `/prompt:*` commands only; remove old `/clarify:*` behavior and shortcuts.
- Provide bounded, untrusted context handling and latest-note-wins correction semantics.
- Validate manually enough to confirm reload, command behavior, preview/correction flow, and shortcut mappings.

## Checklist
- [x] Inspect existing prompt-workbench files, build/runtime patterns, and extension APIs.
- [x] Inspect and mine reusable logic from `../voice-clarify.ts` before deleting it.
- [x] Inspect `../life-improvements.ts` shortcut/help mappings.
- [x] Create/complete prompt-workbench skeleton: `index.ts`, `types.ts`.
- [x] Remove old `../voice-clarify.ts` with no stubs or aliases.
- [x] Define shared types: `CaptureResult`, `ImproveOptions`, `ContextSource`, `PromptTemplate`, `WorkbenchState`, `CorrectionNote`, `ParsedImproveOutput`.
- [x] Add built-in templates under `templates/builtin/` with unique IDs.
- [x] Ensure `prd.md` does not mention `/write-a-prd`.
- [x] Implement `template-parser.ts` with clear frontmatter validation errors.
- [x] Implement `template-loader.ts` with builtin/user/project override order.
- [x] Implement `command-map.ts` mapping all `/prompt:*` preset commands to template IDs.
- [x] Implement `capture.ts` source priority: args, selected-text placeholder, editor, modal fallback.
- [x] Port bounded conversation/session-tail extraction into `conversation.ts` without raw tool-result blobs.
- [x] Implement `options.ts` defaults, template override merging, and readable summaries.
- [x] Implement in-memory `state.ts` for latest workbench state and correction notes.
- [x] Implement `context.ts` default session-tail source, budgets, and untrusted XML rendering.
- [x] Implement `prompt-builder.ts` with latest-note-wins rules, template-as-data, and no-execute/no-tools instructions.
- [x] Implement `model.ts` by adapting streaming/auth/response extraction from old voice clarify.
- [x] Implement `parser.ts` for tagged output with raw fallback and Markdown heading parsing support.
- [x] Implement `editor-actions.ts` for replace editor, copy, and final prompt behavior; never auto-submit.
- [x] Implement minimal `/prompt:improve` end-to-end.
- [x] Implement preview UI in `ui/common.ts` and `ui/preview-overlay.ts` with accept/cancel/copy/regenerate/correction.
- [x] Implement correction-note flow and `/prompt:refine`.
- [x] Register all preset commands: improve, workbench, refine, dictation, agent, prd, concise, criteria, questions, analyze, design, investigate.
- [x] Implement workbench UI in `ui/workbench-overlay.ts`.
- [x] Implement `ui/template-picker.ts`.
- [x] Implement `ui/options-panel.ts`.
- [x] Implement `ui/context-picker.ts`.
- [x] Implement `ui/section-picker.ts` and section remove/edit support.
- [x] Update `../life-improvements.ts` leader shortcuts and help text to remove clarify references.
- [x] Add `README.md` documenting commands, templates, override locations, shortcuts, and breaking clarify removal.
- [x] Run typecheck/build/lint or the closest available verification commands.
- [x] Harness-validate `/prompt:improve` args/editor/modal capture logic.
- [x] Harness-validate `/prompt:*` command registration for improve/prd/dictation/workbench/refine and all presets.
- [x] Manually validate leader shortcut mappings and confirm old clarify commands/insertions are gone.
- [x] Interactively validate Pi `/reload` and `/prompt:` command discovery with pilotty.
- [x] Interactively validate model-backed `/prompt:improve`, accept-to-editor, no auto-submit behavior, `/prompt:prd`, and `/prompt:refine` inside Pi UI with pilotty.
- [x] Interactively validate model-backed `/prompt:dictation` and `/prompt:workbench` inside Pi UI.
- [x] Add a repeatable manual validation checklist for the remaining interactive Pi UI checks.
- [x] Record all verification evidence and unresolved follow-ups.

## Verification
- Read Pi extension docs: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`.
- Inspected old extension: `../voice-clarify.ts`; ported conversation extraction, auth resolution, streaming generation, response extraction, preview/copy/editor behaviors in adapted form.
- Inspected and updated shortcuts: `../life-improvements.ts`.
- Created implementation files under `agent/extensions/prompt-workbench/`: `index.ts`, `types.ts`, `capture.ts`, `conversation.ts`, `context.ts`, `options.ts`, `prompt-builder.ts`, `model.ts`, `parser.ts`, `state.ts`, `editor-actions.ts`, `template-loader.ts`, `template-parser.ts`, `command-map.ts`, `ui/*.ts`, `templates/builtin/*.md`, `README.md`.
- Deleted `../voice-clarify.ts`.
- `npx esbuild index.ts --bundle --platform=node --format=cjs --target=node20 --external:@earendil-works/pi-coding-agent --external:@earendil-works/pi-ai --outfile=/tmp/prompt-workbench-check.cjs` → success.
- `NODE_PATH=/opt/homebrew/lib/node_modules:/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/node_modules node ... createJiti('./index.ts')` → loaded default export as `function`.
- Template load smoke test via jiti → loaded 9 template IDs: `acceptance-criteria`, `coding-agent-request`, `concise-instruction`, `design-architecture-request`, `dictation-cleanup`, `first-principles-analysis`, `prd`, `questions-assumptions`, `read-only-investigation`.
- `test ! -e ../voice-clarify.ts` → `../voice-clarify.ts removed`.
- `rg -n "/clarify:|clarify:" ../life-improvements.ts index.ts command-map.ts README.md templates` → only intentional README note about removal; no command/shortcut insertions.
- `rg -n "/write-a-prd" templates/builtin/prd.md` → no matches.
- Attempted direct `npx tsc --noEmit ...`; local repo has no extension-local dependency install, so TypeScript could not resolve Pi package imports. Used esbuild+jiti runtime smoke checks instead.
- Remaining: interactive command execution/reload validation inside Pi UI for model calls and preview dialogs.
- Iteration 1 follow-up improvement: preview flow now includes `Change template` and `Options` actions in addition to accept/edit/regenerate/correction/copy/sections/cancel.
- Re-ran `npx esbuild index.ts --bundle --platform=node --format=cjs --target=node20 --external:@earendil-works/pi-coding-agent --external:@earendil-works/pi-ai --outfile=/tmp/prompt-workbench-check.cjs` → success.
- Jiti command-registration smoke test registered exactly: `prompt:agent`, `prompt:analyze`, `prompt:concise`, `prompt:criteria`, `prompt:design`, `prompt:dictation`, `prompt:improve`, `prompt:investigate`, `prompt:prd`, `prompt:questions`, `prompt:refine`, `prompt:workbench`.
- Jiti capture smoke test verified source priority: command args → active editor → modal editor.
- Jiti parser smoke test verified `<improved_prompt>` extraction, `<questions>` extraction, Markdown heading parsing, and section removal.
- Iteration 2 improvement: non-UI command runs now send a displayed `prompt-workbench` custom message with generated content instead of trying to apply editor-only behavior when `ctx.hasUI` is false.
- Iteration 2 re-verify: `npx esbuild index.ts --bundle --platform=node --format=cjs --target=node20 --external:@earendil-works/pi-coding-agent --external:@earendil-works/pi-ai --outfile=/tmp/prompt-workbench-check.cjs` → success after non-UI change.
- Iteration 2 command-registration smoke test with mocked `sendMessage` still registers exactly 12 prompt commands.
- Added `docs/manual-validation.md` with explicit `/reload`, `/prompt:*`, preview, refine, no-clarify, and shortcut validation steps for interactive Pi UI.
- Iteration 3 pilotty setup: spawned `pi --no-extensions -e ./index.ts --offline --no-tools` in `/Users/oneopane/.pi/agent/extensions/prompt-workbench`, resized to 120x40, and confirmed startup showed `[Extensions] prompt-workbench`.
- Iteration 3 pilotty `/prompt:` discovery: autocomplete showed prompt-workbench commands including `prompt:improve`, `prompt:agent`, `prompt:prd`, `prompt:dictation`, `prompt:concise`, with `(1/12)`.
- Iteration 3 pilotty no-clarify check: typing `/clarify:` showed no suggestions.
- Iteration 3 pilotty `/reload`: `/reload` returned `Reloaded keybindings, extensions, skills, prompts, themes`; `/prompt:` autocomplete still showed prompt-workbench commands after reload.
- Iteration 3 pilotty `/prompt:improve`: `/prompt:improve make a tiny prompt to list project files, actually read-only only` produced `Improved prompt preview`; accepting inserted the improved prompt into the editor and displayed `Inserted improved prompt into the editor. It was not submitted.`
- Iteration 3 pilotty `/prompt:refine`: after clearing the editor, `/prompt:refine actually require using only ls or find and include acceptance criteria` produced an updated `Improved prompt preview` containing the new constraints. Note: one earlier pilotty attempt appended `/prompt:refine` to existing multiline editor text and submitted it as a normal prompt; this was operator input error, not extension command behavior.
- Iteration 3 pilotty `/prompt:prd`: `/prompt:prd notes for feature add saved searches users need reuse filters acceptance criteria` produced `Improved prompt preview` beginning `Write a detailed Product Requirements Document (PRD) ...`; preview did not show `/write-a-prd`.
- Iteration 4 pilotty setup: spawned `pi --no-extensions -e ./index.ts --offline --no-tools` in `/Users/oneopane/.pi/agent/extensions/prompt-workbench`, resized to 120x40, and confirmed startup.
- Iteration 4 pilotty `/prompt:dictation`: `/prompt:dictation uh so this is notes for next meeting actually make it polished bullets keep my wording` produced `Improved prompt preview` beginning `Polish these notes for the next meeting into clear bullet points...`, matching the dictation-cleanup preset intent.
- Iteration 4 pilotty `/prompt:workbench`: `/prompt:workbench rough task: investigate auth failures actually no implementation` opened `Prompt workbench` configuration UI before generation, with raw capture, template, options, and context summary visible.
- Iteration 4 pilotty workbench template/generate path: choosing `Choose template` opened the `Template` picker; selecting a template returned to workbench with the template reflected; generating produced `Improved prompt preview` for the rough investigation task.
- Iteration 4 final checks: killed pilotty session, reran esbuild bundle successfully, confirmed `../voice-clarify.ts` absent, and `rg -n "/clarify:|clarify:" ../life-improvements.ts index.ts command-map.ts README.md templates` only finds the intentional README breaking-removal note.

## Notes
- Start by reading existing extension code and Pi extension docs if APIs are unclear.
- Prefer incremental compilable slices: skeleton/types/templates/parser/loader, then quick flow, then UI refinements.
- Keep old voice clarify open as reference until reusable code has been ported; then delete `../voice-clarify.ts`.
- The implementation should be a breaking change: no `/clarify:*` commands, aliases, stubs, or shortcut help.
- Ralph loop complete: all checklist items are now validated or documented with evidence.
