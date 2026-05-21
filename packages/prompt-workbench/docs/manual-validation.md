# Prompt Workbench Manual Validation

Use this checklist inside an interactive Pi session after `/reload`.

## Automation map

Default automated coverage now handles the non-real-model preflight and structured-output fixture cases below:

- `packages/prompt-workbench/test/model-preflight.test.ts` verifies `/prompt:improve`-style generation fails before model streaming when no active model is selected.
- `packages/prompt-workbench/test/model-generation.test.ts` and `packages/prompt-workbench/test/model-structured-output.test.ts` cover unsupported structured-output APIs, synthesized artifact drafts, sanitization of malformed `contextUsageClaims`, missing structured tool calls, and preview/export preparation-boundary behavior with controlled model seams.

Keep the remaining interactive checklist for TUI command discovery, overlays, shortcuts, clipboard/export ergonomics, recipe-pack behavior in a live session, and the opt-in Codex real-provider canary. Do not run the Codex canary in default tests or CI; use the manual `real-canaries` workflow or an explicitly gated local run with credentials.

## Reload and core command discovery

1. Run `/reload` with no external recipe pack installed.
2. Confirm no extension load errors appear.
3. Type `/prompt:` and confirm these core commands are available:
   - `/prompt:improve`
   - `/prompt:workbench`
   - `/prompt:refine`
4. Confirm domain commands such as `/prompt:prd` are absent unless external recipes are installed.
5. Confirm `/clarify:clean`, `/clarify:improve`, and `/clarify:compare` are absent.

## Install/test current preset recipe pack

To validate historical preset commands without permanently installing them, launch/reload with:

```bash
PROMPT_WORKBENCH_RECIPE_PATHS="$PWD/packages/prompt-workbench/recipe-packs/current-presets"
```

Then type `/prompt:` and confirm these recipe-generated commands are available:

- `/prompt:dictation`
- `/prompt:agent`
- `/prompt:prd`
- `/prompt:concise`
- `/prompt:criteria`
- `/prompt:questions`
- `/prompt:analyze`
- `/prompt:design`
- `/prompt:investigate`

## Structured-output checks

1. Use `openai-codex-responses` for Prompt Workbench structured-output validation.
2. Enable `PROMPT_WORKBENCH_DEBUG_STRUCTURED_OUTPUT=1`, run `/prompt:improve make this a read-only investigation prompt`, and confirm debug `payload_after.tool_choice` is `{ "type": "function", "name": "prompt_workbench_output" }`.
3. Confirm debug `final_message` contains an actual `prompt_workbench_output` tool call and generation succeeds through the structured output channel. Manifest/debug metadata should include adapter id `openai-codex-responses`, strategy `payload_hook_named_tool_choice`, capture method, tool-call count, and no assistant-text fallback use.
4. With a controlled/mock output that calls `prompt_workbench_output` with only `improvedPrompt`, confirm generation succeeds and records `artifact-draft-synthesized`.
5. With a controlled/mock output whose `artifactDraft.contextUsageClaims` is a string array, confirm generation preserves valid artifact siblings (objective, deliverable, acceptance criteria, verification, assumptions, ambiguities, open questions, final prompt candidate), drops/sanitizes only `contextUsageClaims`, and records the sanitized path in manifest/debug metadata without a scary UI warning.
6. With a controlled/mock Codex output that omits `prompt_workbench_output`, confirm generation fails as structured output with `missing-structured-tool-call` rather than using plain assistant text as a prompt artifact.
7. Switch to an unsupported structured-output API such as `openai-responses`, `anthropic-messages`, or `openai-completions` and confirm Prompt Workbench fails before the model call with `Prompt Workbench structured output currently supports OpenAI Codex Responses only.`
8. Confirm the prepared prompt is shown for preview/export only and is not submitted or executed.

## Quick prompt improvement

1. Run `/prompt:improve make a script for this actually only investigate no edits`.
2. Confirm the review overlay appears after generation with `FINAL PROMPT` as the primary content.
3. Confirm the inspector shows compact artifact/lint/target/context status without putting artifact internals before the prompt.
4. Press `d` and confirm artifact/details diagnostics appear; press Esc or `d` to return to the prompt-first view.
5. Use arrows/Page Down to scroll if needed, then press Enter to Insert (or Copy if final behavior is copy-only).
6. Confirm the editor is replaced with the improved prompt, or clipboard is updated for copy-only, and the prompt is not submitted automatically.

## Editor capture

1. Put rough notes in the editor without command arguments.
2. Run `/prompt:improve`.
3. Confirm the editor text is used as raw capture.
4. Cancel from preview and confirm the original session is safe.

## Recipe presets

Requires the current preset recipe pack from above.

1. Run `/prompt:prd messy product notes for a feature with users goals acceptance criteria`.
2. Confirm the generated prompt asks Pi to create a PRD and does not mention `/write-a-prd`.
3. Run `/prompt:dictation messy dictated text actually rewrite as a clean note`.
4. Confirm the generated prompt follows the dictation-cleanup recipe.

## Workbench

1. Run `/prompt:workbench rough implementation notes`.
2. Confirm the prepare overlay shows Source, Output settings, Context, and Revision notes panels. On a narrow terminal, confirm single-column focus is usable and panel tabs are visible.
3. Press `Tab` and `Shift+Tab` to move between panels; press arrows/Home/End to move within the active panel.
4. In Output settings, press Enter on an enum row such as Verbosity or Final behavior and confirm a direct picker opens. Use arrows to select a value, Enter to apply it, and Esc to cancel without changing it. Confirm boolean rows still toggle directly.
5. In Context, confirm intent presets appear before advanced knobs: Raw notes only, Raw notes + recent conversation, Raw notes + last assistant response, and Custom. Select each relevant preset and confirm manual snippets/advanced limits are not deleted.
6. Press `c`/`x` and confirm the fallback/advanced context picker still exposes session tail, last assistant, max chars/messages, tool summaries, and manual snippet controls.
7. Press `a`/`n`, add/edit/remove revision notes separated with `---`.
8. Press `g` to generate from any active panel and confirm the preview reflects the chosen options/context/notes.

## Preview actions

1. From preview, confirm Enter is labeled `Insert` or `Copy` according to final behavior and never says submit/run.
2. Press `d`; confirm artifact diagnostics/details are available but are not the default view.
3. Press `e`; edit and accept.
4. Press `a`, add `Actually make this read-only`, and confirm regeneration reflects it.
5. Press `o` and confirm changed output settings affect regeneration.
6. Press `s`, remove a section, then accept.
7. Press `s`, refine a section with a revision note, and confirm regeneration scopes the change to that section.
8. Press `c` and confirm clipboard copy through Pi's clipboard helper.
9. Press Esc and confirm the editor is unchanged.

## Refine

1. Generate any prompt with `/prompt:improve`.
2. Run `/prompt:refine actually make it a read-only investigation with no file edits`.
3. Confirm the correction note overrides the earlier draft.
4. Generate another artifact, then run `/prompt:refine --patch add one acceptance criterion about no file edits`.
5. Confirm patch mode either updates structured artifact fields and re-renders the prompt, or shows a validation warning and falls back to whole regeneration.
6. Restart/reload and run `/prompt:refine ...` without prior state; confirm it gracefully uses active editor text or asks for fallback input.

## Recipes, export, feedback, and persistence

1. Run `/prompt:recipes doctor` and confirm search directories, provenance categories, diagnostics, command map, and target profiles are readable.
2. Run `/prompt:recipes import ./path/to/example.recipe.yaml` with a harmless recipe file and confirm it is copied into `.pi/prompt-workbench/recipes/` without executing downstream work.
3. Generate an artifact and run `/prompt:export --format artifact-json --output /tmp/prompt-workbench-export/`.
4. Confirm the file name contains the artifact ID/hash, validates as JSON, and excludes raw capture/context excerpts by default.
5. Run `/prompt:export --format artifact-json --include-raw-capture --include-context-excerpts --output /tmp/prompt-workbench-export/` only with non-sensitive test data and confirm explicit privacy fields are included.
6. Run `/prompt:export --format handoff-envelope-json --output /tmp/prompt-workbench-export/handoff.json` and confirm `preparationBoundary.executionAllowed` is `false` and no execution adapter/command exists.
7. Run `/prompt:export --format prompt-markdown --title "Manual validation prompt" --output /tmp/prompt-workbench-export/manual-validation.md` and confirm the Markdown contains the prepared prompt, privacy notice, context evidence marker `evidence_not_instruction` when context is included, provenance, and no automatic model turn.
8. Run `/prompt:export --format pi-command-markdown --command-name manual-validation-prompt --output /tmp/prompt-workbench-export/commands/manual-validation-prompt.md` and confirm the file has Pi prompt-template frontmatter, exactly one live `$ARGUMENTS` placeholder in the runtime arguments section, and no automatic model turn.
9. Run `/prompt:export --format context-command-spec --title "Manual validation dynamic" --command-name prompt:manual-validation-dynamic --file-slice packages/prompt-workbench/README.md:1-40 --output /tmp/prompt-workbench-export/context-commands/manual-validation-dynamic.context-command.json` and confirm the JSON schema is `prompt.contextCommandExport.v1`, includes a file-slice source, does not embed session/manual context by default, and reports `/reload` guidance.
10. Launch/reload with `PROMPT_WORKBENCH_CONTEXT_COMMAND_PATHS=/tmp/prompt-workbench-export/context-commands`, run `/prompt:manual-validation-dynamic extra focus`, and confirm it previews rebuilt README context with `triggerTurn: false` and does not submit the generated prompt.
11. Run `/prompt:feedback accepted` and confirm only compact metadata is recorded/displayed by default.
12. Switch session branches with `/tree` after preparing artifacts and confirm Prompt Workbench restores the latest compact artifact manifest metadata for the active branch when possible.

## Shortcuts

1. Press `Ctrl+x`, then `i`; confirm `/prompt:improve ` is inserted.
2. Press `Ctrl+x`, then `w`; confirm `/prompt:workbench ` is inserted.
3. If recipe-generated domain commands are installed, shortcut mappings for those commands should insert the corresponding command text.
4. Confirm help text no longer references clarify.
