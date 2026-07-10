# Dependencies

Read this when adding, removing, changing, grouping, or sourcing dependencies in uv projects. Prefer `uv add` and `uv remove` over manual `pyproject.toml` edits unless the user asks for a precise edit or uv cannot express the change.

## Dependency fields

uv-managed projects can use several dependency locations:

- `project.dependencies` for runtime project dependencies;
- `project.optional-dependencies` for extras;
- dependency groups for development/test/docs/lint/etc. dependencies;
- build-system and build-backend dependencies for package builds;
- uv source configuration for non-default package sources.

Inspect existing project conventions before choosing a field. For dependency group details, preserve names and defaults already used by the project.

## Add, remove, and change

- `uv add <requirement>` adds or updates dependencies in `pyproject.toml`, then updates `uv.lock` and the project environment by default.
- `uv add --requirements requirements.txt` imports dependencies from a requirements file.
- `uv remove <name>` removes matching project dependency entries, then updates lock/environment by default.
- Change an existing dependency by running `uv add` with the new specifier or source options.
- Use `--frozen` to avoid re-locking and `--no-sync` to avoid environment sync only when the user understands the tradeoff.

Examples to adapt, not run blindly:

```bash
uv add httpx
uv add 'ruff>=0.8'
uv add --dev pytest
uv add --optional docs mkdocs
uv add --requirements requirements.txt
uv remove httpx
```

Ask before modifying dependencies in a user project. Explain that `uv add` / `uv remove` can change both `pyproject.toml`, `uv.lock`, and `.venv`.

## Dependency sources

uv can attach sources to dependencies so names resolve somewhere other than the default index:

| Source | Use for | Notes |
|---|---|---|
| Index | Packages from a configured index | Read `indexes-auth.md`; watch index priority and dependency-confusion risk. |
| Git | VCS-hosted packages | Prefer pinned refs for reproducibility. |
| URL | Direct wheel/sdist URLs | Treat as supply-chain-sensitive; prefer hashes/pinning where supported. |
| Path | Local package paths | Distinguish editable vs non-editable intent. |
| Workspace member | Dependencies between workspace packages | Read `workspaces.md`; prefer workspace sources for member packages. |
| Platform-specific sources | Different sources per marker/platform | Keep markers explicit and test target platforms. |
| Multiple sources | Fallback/conditional sources | Document why multiple sources are needed. |
| Disabled sources | Ignore uv sources for compatibility/testing | Use intentionally; can change resolution behavior. |

## Platform-specific dependencies

Use environment markers for dependencies that apply only to certain Python versions, platforms, implementations, or extras. If a dependency already exists with different markers, `uv add` may create another entry instead of replacing it. Preserve existing marker style.

## Optional and development dependencies

- Optional dependencies become extras that users can request with `uv sync --extra <name>` or `uv run --extra <name>`.
- Development dependencies are represented with dependency groups in current uv workflows.
- Groups can be nested, configured as default groups, and assigned `requires-python` constraints.
- Legacy `dev-dependencies` may exist; do not migrate blindly unless requested.

Typical group choices:

- `dev` for local developer tooling;
- `test` for test-only dependencies;
- `docs` for documentation tooling;
- `lint` or `format` for code quality tools when a project separates them.

## Build, editable, and virtual dependencies

- Build dependencies belong to the build system/backend configuration, not normal runtime deps.
- Editable dependencies are appropriate for local development or workspace members; for reproducible deployment, consider non-editable installs.
- Virtual dependencies model packages that provide metadata without an installable distribution; verify the current docs before using them because they are less common.

## CLI vs manual edits

Use CLI commands when:

- adding/removing/changing normal dependencies, extras, or groups;
- importing from requirements files;
- adding a source that uv supports directly.

Manual edits are reasonable when:

- restructuring complex TOML;
- editing multiple groups/sources in one controlled patch;
- documenting workspace/source policy;
- uv cannot express a precise desired shape.

After manual edits, use lock/check workflows from `locking-resolution.md` before claiming success.

## Cross-links and gotchas

- Workspaces and workspace-member sources: `workspaces.md`.
- Private indexes, alternate indexes, auth, certificates: `indexes-auth.md`.
- Lock/sync strategy and upgrade behavior: `locking-resolution.md`.
- Project lifecycle and `.venv`: `projects.md`.

Gotchas:

- `uv remove` removes project dependency declarations, not packages manually installed with `uv pip install`.
- `--frozen` can add a dependency verbatim without verifying it exists or is compatible.
- Exact syncs can remove extraneous packages; ask before syncing.
- Index/source changes can affect supply-chain security.
