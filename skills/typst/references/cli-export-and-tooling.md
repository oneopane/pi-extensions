# CLI, Export, and Tooling

## Core commands

- `typst compile src/main.typ`
- `typst watch src/main.typ`
- `typst compile src/main.typ build/output.pdf`
- `typst init @preview/template-name`
- `typst compile --font-path assets/fonts src/main.typ`
- `typst fonts`
- `typst help`

## Useful flags to remember

- `--format pdf|png|svg|html` when extension inference is not enough
- `--root DIR` for project-root-sensitive paths
- `--input key=value` for values exposed through `sys.inputs`
- `--package-path DIR` or `--package-cache-path DIR` when package lookup is part of the problem
- `--timings` for performance investigation

## Export defaults

- PDF is the default and safest target.
- PNG and SVG are visual exports; multi-page exports need an output path template.
- HTML export is experimental and incomplete. Use it only when explicitly requested, and enable it with `--features html` plus `--format html` or an `.html` output path.

## Practical workflow

1. Compile once to confirm the baseline.
2. Switch to `typst watch` during iterative edits.
3. If fonts are involved, verify discovery explicitly with `typst fonts` or `--font-path`.
4. Keep output paths separate from sources for non-trivial projects.
5. If editor behavior is confusing, compare it against plain CLI behavior.

## Font guidance

- Unknown-font problems are often environment or path problems, not document-logic problems.
- Prefer project-local font directories plus `--font-path` when reproducibility matters.
- If needed, ignore system fonts to isolate the source of a mismatch.

## Editor tooling

- Tinymist is the main Typst language-service/editor stack to mention when users need editor support.
- Use editor previews for fast feedback, but trust CLI compilation when diagnosing environment, font, package, or export issues.

## Accessibility-aware export notes

- Tagged PDF is the default baseline for PDF output.
- If the user asks for accessible output, preserve Typst's semantic elements and verify alt text for images and important equations before chasing style tweaks.
