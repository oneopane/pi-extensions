# Projects

Read this for normal uv-managed application and library repositories. Project commands are the default interface when a repo has or should have `pyproject.toml` and `uv.lock`. Use `dependencies.md` for dependency details and `locking-resolution.md` for resolver/lockfile strategy.

## Project files and discovery

uv projects center on:

- `pyproject.toml` — project metadata, dependencies, build-system, uv config, workspace config;
- `uv.lock` — uv's lockfile for reproducible project environments;
- `.venv` — the default project environment managed by `uv run` / `uv sync`;
- `.python-version` — optional Python request used for interpreter selection.

Before modifying an existing project, inspect these files and identify whether the repo is a workspace.

## Creating projects

Use `uv init` to create new project structure. Common shapes from the docs:

- application;
- packaged application;
- library;
- project with extension modules;
- minimal project;
- explicit target directory.

Prefer `uv init` over hand-building boilerplate unless the user requests a precise file layout. Ask before creating files in a non-empty directory.

## Layout expectations

The project environment is normally `.venv` and is derived from `pyproject.toml`, `uv.lock`, selected extras/groups, and Python selection. Do not commit `.venv`. Commit `uv.lock` for applications and most reproducible project workflows unless the project has an explicit policy otherwise.

`pylock.toml` is a standardized lock format distinct from `uv.lock`; use export workflows when a standardized or tool-specific output is needed.

## Running commands

- `uv run <command>` runs a command in the project environment, locking/syncing as needed by default.
- `uv run --with <requirement> <command>` can request additional temporary dependencies.
- `uv run script.py` may trigger script behavior when the target is a standalone script with inline metadata; see `scripts.md`.
- `--active` prefers the active virtual environment in contexts where the user explicitly wants it; otherwise use the project environment.
- `--no-sync`, `--locked`, and `--frozen` change lock/sync behavior. Explain the tradeoff before using them.

## Locking and syncing

- `uv lock` updates or creates `uv.lock` without syncing the environment.
- `uv sync` syncs the environment from the project lockfile; by default it can remove extraneous packages.
- `uv sync --inexact` keeps extraneous packages unless they conflict.
- `uv sync --all-extras`, `--extra`, `--all-groups`, `--group`, and related exclusion flags control what dependency sets are installed.
- `uv sync --no-editable` installs editable dependencies, project, and workspace members as non-editable.
- `uv run` and other commands may lock/sync automatically unless `--locked`, `--frozen`, or `--no-sync` is used.

Ask before running sync commands in a user project, especially exact syncs that can remove packages from an environment.

## Inspecting and exporting

- `uv tree` displays the resolved dependency tree for project dependencies.
- `uv export` exports lockfile contents. Current docs cover `requirements.txt`, `pylock.toml`, and CycloneDX SBOM formats.
- Use exports for interoperability; keep `uv.lock` as the uv-native source of truth.

## Version command

`uv version` reads or updates the project's version. Updating is a project-file and lock/sync mutation; inspect project metadata and ask before changing it.

## Default workflow for agents

1. Inspect `pyproject.toml`, `uv.lock`, `.python-version`, workspace config, and project docs.
2. Classify the request: create project, run command, add/remove dependency, lock/sync, inspect tree, export, version, build/publish.
3. Prefer uv project commands over manual TOML edits when uv supports the change.
4. Explain intended file/environment changes.
5. After user-approved mutations, suggest project validation such as tests, `uv run ...`, `uv tree`, or lockfile review.

## Common flags to understand

- `--locked`: assert the lockfile remains unchanged; fail if it would need updates.
- `--frozen`: do not update the lockfile.
- `--no-sync`: avoid syncing the environment; implies project deps are ignored for that execution context.
- `--offline`: avoid network access and use cached data.
- `--exclude-newer` / per-package equivalent: constrain candidates by upload time for reproducibility.
- `--python` / Python-selection flags: choose interpreter for command/project context.
- index flags: use `indexes-auth.md` before changing package sources.

## Cross-links

- Dependencies: `dependencies.md`
- Workspaces: `workspaces.md`
- Locking/resolution: `locking-resolution.md`
- Python selection: `python-versions.md`
- Build/publish: `build-publish.md`
