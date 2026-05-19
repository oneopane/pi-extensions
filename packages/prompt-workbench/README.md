# Prompt Workbench

Prompt Workbench turns rough chronological notes into a stronger prompt without automatically submitting it.

## Core commands

These commands are always registered:

- `/prompt:improve` — generic prompt improvement
- `/prompt:workbench` — configure options and context before generation
- `/prompt:refine` — add a latest-wins correction note and regenerate

Domain commands such as `/prompt:prd`, `/prompt:dictation`, and `/prompt:investigate` are generated from external recipes. Install the current preset recipe pack if you want the historical preset commands.

Input priority is command args, future selected-text hook, active editor contents, then a modal editor fallback.

## Current preset recipe pack

The historical built-in presets have moved to a recipe-pack source:

```text
packages/prompt-workbench/recipe-packs/current-presets/
```

This directory is not loaded automatically as runtime built-in data. Install it by copying recipes into the user recipe directory:

```bash
mkdir -p ~/.pi/agent/prompt-workbench/recipes
cp packages/prompt-workbench/recipe-packs/current-presets/*.recipe.yaml \
  ~/.pi/agent/prompt-workbench/recipes/
```

Or test it without installing:

```bash
PROMPT_WORKBENCH_RECIPE_PATHS="$PWD/packages/prompt-workbench/recipe-packs/current-presets" pi
```

The pack provides:

- `/prompt:agent`
- `/prompt:prd`
- `/prompt:dictation`
- `/prompt:concise`
- `/prompt:criteria`
- `/prompt:questions`
- `/prompt:analyze`
- `/prompt:design`
- `/prompt:investigate`

## Recipe files

Recipes are YAML or JSON files ending with:

```text
*.recipe.yaml
*.recipe.yml
*.recipe.json
```

Default recipe search order, low to high precedence:

1. `${XDG_CONFIG_HOME:-~/.config}/pi/prompt-workbench/recipes/`
2. `~/.pi/agent/prompt-workbench/recipes/`
3. `<cwd>/.pi/prompt-workbench/recipes/`
4. `PROMPT_WORKBENCH_RECIPE_PATHS` entries

Example:

```yaml
schemaVersion: prompt.recipe.v1
assetType: recipe
id: my-recipe
label: My recipe
description: Improve rough notes for my task.
command:
  enabled: true
  name: prompt:my-recipe
defaults:
  verbosity: balanced
selectionHints:
  - example
improvementGuidance: |
  Transform the raw capture into a clear downstream prompt for my task.
```

## Interactive UI

`/prompt:improve` opens a Markdown preview overlay. Keys: Enter accepts into the editor without submitting, `e` edits, `r` regenerates, `a` adds a correction note, `p` changes prompt shape when legacy templates are available, `o` edits options, `c` copies, `s` edits/refines sections, and Esc cancels. Arrow keys, Page Up/Down, Home/End, and mouse wheel input scroll long prompts.

`/prompt:workbench` opens an overlay showing raw capture, prompt shape, options, context, and correction notes before generation. Keys: Enter/`g` generates, `r` edits raw capture, `t` changes prompt shape when legacy templates are available, `o` edits options, `x` edits context, `n` edits correction notes, and Esc cancels.

## Legacy templates

The extension no longer ships built-in domain templates. The old Markdown template parser/loader remains only as a compatibility path for user/project templates while recipes become the primary architecture.

Legacy template search order:

1. `~/.pi/agent/prompt-workbench/templates/`
2. `<cwd>/.pi/prompt-workbench/templates/`

Later templates override earlier templates by `id`.

## Shortcuts

If `../life-improvements.ts` maps leader keys to recipe-generated domain commands, those shortcuts require the corresponding recipe commands to be installed.

## Breaking change

The old voice clarify extension and `/clarify:*` commands are intentionally removed. There are no aliases or stubs.
