# Typst Reference Index

Read this file first, then load only the topic you need.

## Pick a path

- New document, project cleanup, or refactor -> `project-structure.md`
- Page setup, global restyling, template cleanup, repeated formatting -> `styling-and-layout.md`
- Equations, figures, tables, labels, references, bibliography -> `math-figures-tables-citations.md`
- Template usage, package imports, `typst init`, local-vs-preview packages -> `templates-and-packages.md`
- Package internals, WASM plugins, Mermaid-style integrations, build-tool boundaries -> `plugins-and-build-integration.md`
- Compile/watch/export/fonts/editor loop -> `cli-export-and-tooling.md`
- Errors, missing fonts, broken imports, unresolved refs/cites, odd layout behavior -> `debugging-and-gotchas.md`

## Agent defaults

- Preserve semantic structure first; tune appearance second.
- Prefer local refactors over whole-document rewrites.
- Compile early if `typst` is available.
- When the cause is unclear, shrink to a minimal reproducible document.
