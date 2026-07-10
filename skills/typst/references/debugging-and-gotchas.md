# Debugging and Gotchas

## Debugging order

1. Syntax and parser errors
2. Imports, templates, or package wiring
3. Fonts and asset paths
4. Labels, references, bibliography, or citations
5. Page and layout interactions
6. Export-target limitations

## Common pain points

- unknown or missing fonts
- broken imports or package references
- bibliography file or citation-key mismatches
- unresolved labels or references
- figure/table structure that is not actually referenciable
- table structure not matching the intended columns
- layout surprises caused by page, column, or container settings
- HTML expectations that do not match current Typst export capabilities

## Agent playbook

- Reproduce the failure with plain `typst compile` if possible.
- Confirm the real entrypoint and the exact imported files.
- Verify literal file paths, package specifiers, and font paths before changing content.
- Reduce the problem to the smallest Typst file that still fails.
- Fix one class of problem at a time; do not mix package, font, and layout changes in one step.
- When a visual issue persists, inspect page setup and figure/table wrappers before tweaking paragraphs manually.

## Fast checks by symptom

### Font error

- Run `typst fonts`.
- Verify the requested family name literally matches a discovered font family.
- If the project bundles fonts, add `--font-path` and retest.

### Package or template issue

- Confirm the import path or `@preview/...` version.
- Compile outside the editor to distinguish editor-cache problems from Typst problems.
- If using local packages, verify the namespace and install path.

### Broken references or citations

- Confirm the target has a label or the document contains a bibliography.
- Confirm `@name` or citation keys match exactly.
- Prefer labels on figures/tables/headings instead of hardcoded text references.

### Layout issue

- Check page settings, columns, and figure/table wrappers first.
- Replace manual spacing with structural fixes where possible.
- Scope style rules more narrowly if a global rule caused the regression.

### HTML/export mismatch

- Reset expectations: HTML export is experimental and will not mirror PDF perfectly.
- Confirm the task really needs HTML before restructuring the document around it.
