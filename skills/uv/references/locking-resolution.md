# Locking, resolution, and reproducibility

Read this for `uv.lock`, requirements locks, resolver behavior, sync semantics, upgrades, and reproducible outputs. Explain what files and environments will change before suggesting lock or sync commands.

## Lockfile families

- `uv.lock` is uv's native project/workspace lockfile. Use it with `uv lock`, `uv sync`, and `uv run` in uv projects.
- `requirements.txt` outputs from `uv pip compile` are pip-compatible pinned requirements for raw environment or legacy workflows.
- `pylock.toml` is a standardized export format for interoperability.
- CycloneDX SBOM export documents resolved packages for supply-chain tooling.

Use `uv.lock` as the uv-native source of truth. Export only when another tool or workflow needs a different format.

## Project lock and sync commands

- `uv lock` updates or creates `uv.lock` without installing into the environment.
- `uv sync` installs the locked project into the environment and can remove extraneous packages by default.
- `uv run` may lock and sync automatically before command execution.
- `uv export` exports lockfile content to `requirements.txt`, `pylock.toml`, or CycloneDX SBOM formats.

Important flags:

- `--locked`: assert the lockfile will not change; fail if it would need updates.
- `--frozen`: use the lockfile without updating it.
- `--no-sync`: avoid syncing the environment.
- `--inexact` on sync: keep extraneous packages unless they conflict.
- extras/groups flags: choose optional dependencies and dependency groups.
- upgrade flags: allow all or selected packages to move.

## pip-compatible compile and sync

- `uv pip compile` compiles requirements/constraints to pinned requirements output.
- `uv pip sync` makes a target environment match requirements inputs and can remove packages.
- Use constraints, build constraints, and overrides only when their role is documented.
- Do not use `uv pip compile/sync` for a uv project unless the goal is requirements-file interoperability.

## Resolver topics to account for

Current uv docs cover these resolution concerns:

- dependency specifiers and metadata;
- platform markers and common marker values;
- platform-specific, universal, limited-environment, and required-environment resolution;
- dependency preferences and resolution strategies such as highest vs lowest-direct/lowest style constraints;
- pre-release handling;
- multi-version resolution;
- constraints and overrides;
- conflicts and lower bounds;
- reproducible resolutions;
- dependency cooldowns;
- source distributions and build behavior;
- lockfile versioning.

When a result seems surprising, inspect markers, sources, indexes, Python requirements, extras/groups, and constraints before deleting lockfiles.

## Reproducibility controls

Use these when deterministic or historical rebuilds matter:

- commit `uv.lock` for uv projects where reproducible environments matter;
- use `--locked` in CI to fail on missing/stale lock updates;
- use `--frozen` when the lockfile must not be updated during a command;
- use `exclude-newer` / per-package exclude-newer settings to limit candidates by upload time;
- export requirements or `pylock.toml` only for consumers that cannot read `uv.lock`;
- generate CycloneDX SBOMs for audit/supply-chain handoff workflows.

## Upgrade policy

- Prefer targeted upgrades (`--upgrade-package` / package-specific workflows) when the user asks to update one dependency.
- Use full upgrades only when the user wants broad dependency movement.
- Review lockfile diffs after upgrades and run project tests.
- For groups/extras, be explicit about which dependency sets are included.

## Destructive sync warnings

Before `uv sync` or `uv pip sync`, state:

1. the target environment;
2. the desired-state files (`uv.lock`, `pyproject.toml`, requirements files);
3. whether extraneous packages may be removed;
4. whether editable installs or workspace members are involved.

Ask before exact syncs in user environments. Do not delete `.venv` or regenerate lockfiles as a first troubleshooting step.

## Command selection

- uv project: `uv lock`, `uv sync`, `uv run`, `uv export`.
- raw venv/requirements workflow: `uv pip compile`, `uv pip sync`.
- standalone script: script locking/reproducibility in `scripts.md`.

## Cross-links

- Projects: `projects.md`.
- Dependencies and sources: `dependencies.md`.
- pip-compatible workflows: `pip-interface.md`.
- Virtual environments: `virtual-environments.md`.
- Indexes and auth: `indexes-auth.md`.
