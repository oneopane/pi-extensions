# Workspaces

Read this for uv multi-package projects. A uv workspace is a project-level feature with a shared lockfile and explicit member packages, not a generic monorepo abstraction.

## Core model

A workspace has:

- a workspace root with `pyproject.toml` configuration;
- workspace members, typically packages in subdirectories;
- one shared `uv.lock` for all members;
- dependency source declarations that identify workspace members as package sources.

Use workspaces when packages are developed, locked, and tested together. Avoid workspaces when packages need independent lockfiles, independent release cadence, or only happen to live in the same repository.

## Workspace sources

When one member depends on another, declare the dependency normally and configure a workspace source for that package. This tells uv to resolve the dependency from the workspace member instead of an index or arbitrary path.

Distinguish:

- **workspace member source** — package participates in the shared workspace and lock;
- **path dependency** — local dependency outside or not participating as a workspace member;
- **editable install behavior** — installation mode for development, not the same as membership.

Prefer workspace sources for member-to-member dependencies. Use path sources for local packages that should not join the workspace.

## Layout patterns

Common layouts include:

```text
repo/
  pyproject.toml       # workspace root
  uv.lock
  packages/
    lib-a/pyproject.toml
    lib-b/pyproject.toml
  apps/
    service/pyproject.toml
```

or a smaller root-plus-package layout:

```text
repo/
  pyproject.toml
  uv.lock
  lib/pyproject.toml
```

Choose explicit member globs that match intended packages only. Be careful with generated directories, examples, vendored code, or nested projects that should not become members.

## Inspection commands

| Command | Use for | Risk |
|---|---|---|
| `uv workspace metadata` | Show machine-readable workspace metadata | Read-only; output schema may be consumed by tools, so verify current docs before depending on exact fields. |
| `uv workspace dir` | Print the workspace root directory | Read-only; useful in scripts and diagnostics. |
| `uv workspace list` | List workspace members | Read-only; use before changing membership or sources. |

## Migration checklist

1. Inspect all `pyproject.toml` files and current dependency relationships.
2. Decide the workspace root and member globs.
3. Identify packages that should remain path dependencies or separate projects.
4. Convert member-to-member dependencies to workspace sources.
5. Generate/update the shared `uv.lock` only after explaining the change.
6. Run project tests/commands from representative members.
7. Document release/versioning expectations if members publish independently.

## When not to use workspaces

Avoid a uv workspace when:

- packages require separate incompatible dependency locks;
- only one package is active and others are vendored examples;
- teams need independent release and dependency-update cadence;
- a simple path dependency is enough;
- repository tooling assumes independent environments per package.

## Safety and gotchas

- Workspace changes can affect all members through the shared lockfile.
- Member globs can accidentally include directories the user did not intend.
- Workspace sources are not the same as index, Git, URL, or generic path sources; choose intentionally.
- Ask before converting an existing repository to a workspace or regenerating a shared lockfile.

## Cross-links

- Project basics and lock/sync behavior: `projects.md`.
- Dependency sources and groups: `dependencies.md`.
- Resolution and lockfile details: `locking-resolution.md`.
