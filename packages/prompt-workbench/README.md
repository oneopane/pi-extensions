# Prompt Workbench

Prompt Workbench turns rough chronological notes into a stronger prompt without automatically submitting it.

## Commands

- `/prompt:improve` — default coding-agent prompt improvement
- `/prompt:workbench` — configure template, options, and context before generation
- `/prompt:refine` — add a latest-wins correction note and regenerate
- `/prompt:dictation`
- `/prompt:agent`
- `/prompt:prd`
- `/prompt:concise`
- `/prompt:criteria`
- `/prompt:questions`
- `/prompt:analyze`
- `/prompt:design`
- `/prompt:investigate`

Input priority is command args, future selected-text hook, active editor contents, then a modal editor fallback.

## Interactive UI

`/prompt:improve` opens a Markdown preview overlay. Keys: Enter accepts into the editor without submitting, `e` edits, `r` regenerates, `a` adds a correction note, `p` changes template, `o` edits options, `c` copies, `s` edits/refines sections, and Esc cancels. Arrow keys, Page Up/Down, Home/End, and mouse wheel input scroll long prompts.

`/prompt:workbench` opens an overlay showing raw capture, template, options, context, and correction notes before generation. Keys: Enter/`g` generates, `r` edits raw capture, `t` changes template, `o` edits options, `x` edits context, `n` edits correction notes, and Esc cancels.

## Templates

Built-ins live in `templates/builtin/*.md`. Templates are Markdown with YAML frontmatter. `defaultOptions` keys and values are validated when templates load:

```md
---
id: my-template
label: My template
description: What this template does.
defaultOptions:
  verbosity: balanced
selectionHints:
  - example
---

# Objective

Template body here.
```

Override search order is:

1. Built-ins in this extension
2. `~/.pi/agent/prompt-workbench/templates/`
3. `<cwd>/.pi/prompt-workbench/templates/`

Later templates override earlier templates by `id`.

## Shortcuts

`../life-improvements.ts` maps the leader key (`Ctrl+x`) to prompt workbench commands:

- `i` → `/prompt:improve`
- `w` → `/prompt:workbench`
- `c` → `/prompt:dictation`
- `a` → `/prompt:agent`
- `P` → `/prompt:prd`
- `q` → `/prompt:questions`

## Breaking change

The old voice clarify extension and `/clarify:*` commands are intentionally removed. There are no aliases or stubs.
