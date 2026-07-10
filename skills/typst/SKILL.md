---
name: typst
description: Use when working on Typst (.typ) documents or the Typst CLI, especially for writing, editing, refactoring, layout, math, figures, tables, citations, templates, fonts, compile/watch/export workflows, or debugging.
---

# Typst

Use this skill to work on Typst documents pragmatically: preserve semantics, keep styling centralized, and verify changes with the Typst CLI when available.

## Operating defaults

- Treat Typst documents as structured programs, not just styled text.
- Prefer semantic elements, labels, references, figures, tables, and bibliography workflows over manual visual formatting.
- Prefer local conventions and existing templates over introducing a new document architecture.
- Centralize repeated styling in template/module files, `set` rules, `show` rules, or small helper functions.
- Default to PDF output unless the user explicitly needs another target.
- Treat HTML export as experimental and non-production unless the user explicitly asks to explore it.

## Workflow

1. Find the document entrypoint and current project layout.
2. Classify the task: structure, styling/layout, content elements, packages/templates, plugins/build integration, CLI/export, or debugging.
3. Read only the relevant reference file(s) below.
4. Make the smallest semantic change that solves the problem.
5. Compile or explain how to verify the result.
6. If something breaks, reduce it to the smallest reproducible Typst example before broad rewrites.

## Dispatch

- Start here: `references/00-index.md`
- Project layout and refactors: `references/project-structure.md`
- Styling, page setup, templates, and layout: `references/styling-and-layout.md`
- Math, figures, tables, labels, citations, bibliography: `references/math-figures-tables-citations.md`
- Using templates and packages in projects: `references/templates-and-packages.md`
- Packages, WASM plugins, and build integration patterns: `references/plugins-and-build-integration.md`
- CLI commands, fonts, export targets, editor loop: `references/cli-export-and-tooling.md`
- Common failures and debugging order: `references/debugging-and-gotchas.md`

## Scope boundaries

Use this skill for:

- drafting, editing, and restructuring Typst documents
- refactoring Typst projects for maintainability
- fixing common compile, package, font, reference, and layout issues
- using Typst templates and packages as a document author
- reasoning about Typst packages, WASM plugins, and document-adjacent build integration
- local compile/watch/export workflows

Do not use this skill as the primary guide for:

- publishing Typst packages to Universe
- deep PDF/A or PDF/UA compliance work
- production HTML export pipelines
- advanced Typst compiler internals
- non-Typst editorial decisions unrelated to source or build workflow
