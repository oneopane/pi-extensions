# Math, Figures, Tables, and Citations

## Use this file for

- inline and block math
- equation alignment and math syntax issues
- figures with captions and references
- tables with headers, captions, and references
- labels, cross-references, citations, and bibliography setup

## Proven defaults

- Use labels and references instead of hardcoded numbering.
- Use `figure(...)` when captions and references matter.
- Wrap captioned or referenced tables in `figure(table(...), caption: [...])`.
- Use `table.header(...)` for header rows.
- Keep bibliography setup explicit and near the document root.
- When math is broken, inspect delimiters, spacing, identifiers, and alignment markers first.

## Key patterns

### Math

- Use Typst math syntax for equations instead of forcing text-mode formatting.
- Remember that block equations can use alignment points with `&`.
- For multi-letter identifiers in math, verify whether they should be variables/functions or quoted text.
- If accessibility matters, add natural-language `alt` text for important equations.

### Figures and references

- Put images or tables inside `figure(...)` when they need captions, numbering, or placement control.
- Attach labels with `<name>` and reference them with `@name`.
- Prefer references in prose over phrases like "the figure above" or hardcoded numbers.

### Tables

- Start with `table(columns: ...)` and make the structure correct before styling it.
- Check that the number of cells matches the column layout you intended.
- Use `table.header(...)` for real header rows.
- Prefer column sizing and table options over manual padding hacks.

### Citations and bibliography

- Add one bibliography with `#bibliography("works.bib")` or a Hayagriva file.
- Typst supports Hayagriva natively and also accepts BibLaTeX `.bib` files.
- Cite with `@key` after the bibliography is present in the document.
- Verify literal citation keys and bibliography paths before changing style logic.

## Typical failure checks

- missing or misspelled citation keys
- bibliography file path mismatch
- figure or table missing a label
- unresolved `@label` because the target is not referenciable
- table content not matching the declared column count
- math syntax drifting toward normal code syntax
- alignment markers `&` or math delimiters placed incorrectly

## Safe debugging order

1. Confirm the element is structurally correct.
2. Confirm labels or citation keys exist exactly as written.
3. Confirm the bibliography or asset path resolves from the current file layout.
4. Only then adjust styling or layout around the element.
