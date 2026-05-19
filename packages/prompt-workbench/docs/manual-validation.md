# Prompt Workbench Manual Validation

Use this checklist inside an interactive Pi session after `/reload`.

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

## Quick prompt improvement

1. Run `/prompt:improve make a script for this actually only investigate no edits`.
2. Confirm a Markdown preview overlay appears after generation.
3. Use arrows/Page Down to scroll if needed, then press Enter to accept.
4. Confirm the editor is replaced with the improved prompt and the prompt is not submitted automatically.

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
2. Confirm the workbench overlay shows raw capture, prompt shape, options, context, and correction-note summaries.
3. Press `o` and change verbosity or final behavior.
4. Press `x` and toggle context, enable last-assistant-message, or add a manual snippet.
5. Press `n`, add/edit/remove correction notes separated with `---`.
6. Press Enter/`g` to generate and confirm the preview reflects the chosen options/context/notes.

## Preview actions

1. From preview, press `e`; edit and accept.
2. From preview, press `a`, add `Actually make this read-only`, and confirm regeneration reflects it.
3. From preview, press `o` and confirm changed options affect regeneration.
4. From preview, press `s`, remove a section, then accept.
5. From preview, press `s`, refine a section with a correction note, and confirm regeneration scopes the change to that section.
6. From preview, press `c` and confirm clipboard copy through Pi's clipboard helper.
7. From preview, press Esc and confirm the editor is unchanged.

## Refine

1. Generate any prompt with `/prompt:improve`.
2. Run `/prompt:refine actually make it a read-only investigation with no file edits`.
3. Confirm the correction note overrides the earlier draft.
4. Restart/reload and run `/prompt:refine ...` without prior state; confirm it gracefully uses active editor text or asks for fallback input.

## Shortcuts

1. Press `Ctrl+x`, then `i`; confirm `/prompt:improve ` is inserted.
2. Press `Ctrl+x`, then `w`; confirm `/prompt:workbench ` is inserted.
3. If recipe-generated domain commands are installed, shortcut mappings for those commands should insert the corresponding command text.
4. Confirm help text no longer references clarify.
