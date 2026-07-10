# Styling and Layout

## Core principles

- Use `set` rules for consistent defaults.
- Use `show` rules when rendering needs transformation or conditional styling.
- Centralize page setup, heading behavior, figure/table appearance, and text defaults.
- Preserve semantic elements while changing appearance.
- Prefer scoped rules when only one part of the document should change.

## Common tasks

- page size, margins, columns, headers, and footers
- heading numbering and spacing
- reusable template functions and `.with(...)` customization
- converting ad-hoc formatting into shared rules
- moving repeated figure/table/text styling out of content sections

## Layout guardrails

- Do not use manual spacing as the first fix for structural layout problems.
- Avoid moving primary document content into headers or footers unless the existing template already relies on that pattern.
- If a layout issue spans many elements, inspect page and container rules before editing each block individually.
- If only one region needs a change, scope the rule instead of changing the whole document.

## Restyling workflow

1. Find where global style is currently defined.
2. Decide whether the change is local, section-scoped, or document-wide.
3. Convert repeated inline formatting into one `set` rule, `show` rule, or helper function.
4. Recompile and inspect the affected pages, not just one line.
5. If the change causes collateral damage, narrow the rule's scope.

## Good defaults

- Keep style definitions near the document root or in one imported template file.
- Prefer figure/table captions and labels over hand-built caption text.
- When a document grows, separate content files from the styling/template layer.
