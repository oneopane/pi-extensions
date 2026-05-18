# Prompt Workbench Manual Validation

Use this checklist inside an interactive Pi session after `/reload`.

## Reload and command discovery

1. Run `/reload`.
2. Confirm no extension load errors appear.
3. Type `/prompt:` and confirm these commands are available:
   - `/prompt:improve`
   - `/prompt:workbench`
   - `/prompt:refine`
   - `/prompt:dictation`
   - `/prompt:agent`
   - `/prompt:prd`
   - `/prompt:concise`
   - `/prompt:criteria`
   - `/prompt:questions`
   - `/prompt:analyze`
   - `/prompt:design`
   - `/prompt:investigate`
4. Confirm `/clarify:clean`, `/clarify:improve`, and `/clarify:compare` are absent.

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

## Presets

1. Run `/prompt:prd messy product notes for a feature with users goals acceptance criteria`.
2. Confirm the generated prompt asks Pi to create a PRD and does not mention `/write-a-prd`.
3. Run `/prompt:dictation messy dictated text actually rewrite as a clean note`.
4. Confirm the generated prompt follows the dictation-cleanup template.

## Workbench

1. Run `/prompt:workbench rough implementation notes`.
2. Confirm the workbench overlay shows raw capture, template, options, context, and correction-note summaries.
3. Press `t` and change template to `Read-only investigation`.
4. Press `o` and change verbosity or final behavior.
5. Press `x` and toggle context, enable last-assistant-message, or add a manual snippet.
6. Press `n`, add/edit/remove correction notes separated with `---`.
7. Press Enter/`g` to generate and confirm the preview reflects the chosen template/options/context/notes.

## Preview actions

1. From preview, press `e`; edit and accept.
2. From preview, press `a`, add `Actually make this read-only`, and confirm regeneration reflects it.
3. From preview, press `p` and confirm regeneration uses the new template.
4. From preview, press `o` and confirm changed options affect regeneration.
5. From preview, press `s`, remove a section, then accept.
6. From preview, press `s`, refine a section with a correction note, and confirm regeneration scopes the change to that section.
7. From preview, press `c` and confirm clipboard copy through Pi's clipboard helper.
8. From preview, press Esc and confirm the editor is unchanged.

## Refine

1. Generate any prompt with `/prompt:improve`.
2. Run `/prompt:refine actually make it a read-only investigation with no file edits`.
3. Confirm the correction note overrides the earlier draft.
4. Restart/reload and run `/prompt:refine ...` without prior state; confirm it gracefully uses active editor text or asks for fallback input.

## Shortcuts

1. Press `Ctrl+x`, then `i`; confirm `/prompt:improve ` is inserted.
2. Press `Ctrl+x`, then `w`; confirm `/prompt:workbench ` is inserted.
3. Press `Ctrl+x`, then `c`; confirm `/prompt:dictation ` is inserted.
4. Press `Ctrl+x`, then `a`; confirm `/prompt:agent ` is inserted.
5. Press `Ctrl+x`, then `P`; confirm `/prompt:prd ` is inserted.
6. Press `Ctrl+x`, then `q`; confirm `/prompt:questions ` is inserted.
7. Confirm help text no longer references clarify.
