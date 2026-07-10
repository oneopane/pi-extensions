# Templates and Packages

Use this file when the task involves bootstrapping a project from a template or using community/local Typst packages inside a document.

## Scope

In scope here:

- initializing a document from a Typst template
- using packages from Typst Universe in a document
- using local packages during document work
- fixing package import and package-path issues as a package user

Out of scope here:

- authoring or publishing packages
- `typst.toml` manifest design beyond basic awareness

## User-side package rules

- Prefer full package imports with an explicit version, e.g. `#import "@preview/package-name:1.2.3": thing`.
- Keep package imports near the top-level template or document root unless there is a strong reason not to.
- Prefer one package version per project; avoid mixing competing layout packages without a clear reason.
- When a package is only local to the machine, use a local namespace such as `@local/...`.

## Template and package workflows

### Start from a template

- Use `typst init @preview/template-name` to create a project from a template.
- If the version is omitted, the CLI can default to the latest available version.
- After initialization, inspect the generated entrypoint and template wiring before editing content.

### Use a published package

- Import published preview packages as `@preview/{name}:{version}`.
- Keep the version pinned explicitly so the document is reproducible.
- If package behavior changes, confirm the imported version before deeper debugging.

### Use a local package

- Local packages can live under Typst's data-dir package tree and be imported with a custom namespace such as `@local/mypkg:1.0.0`.
- If a local package is not found, verify the package path and namespace before editing document code.

## Common failure checks

- wrong package name or version in `@preview/...`
- relying on an unpinned or different package version than expected
- local package installed in the wrong directory tree
- editor integration failing while plain `typst compile` works
- package import issue confused with a font or asset issue inside the package

## Practical advice

- When debugging package issues, compile with the Typst CLI outside the editor first.
- Keep package-dependent style logic near the document root so it is easy to swap or remove.
- Do not turn a document task into package-authoring work unless the user explicitly asks for that.
