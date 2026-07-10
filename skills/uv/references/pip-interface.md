# pip-compatible interface

Read this for raw virtual environments, requirements files, and legacy `pip` / `pip-tools` workflows. Do not use `uv pip` as the default for uv-managed projects; use project commands from `projects.md` unless the user explicitly needs pip-compatible behavior.

## When to use `uv pip`

Use `uv pip` for:

- existing `requirements.txt` / `requirements.in` workflows;
- raw virtual environments created by `uv venv`, `python -m venv`, or another tool;
- Docker/CI flows that intentionally install from requirements files;
- pip-tools style compile/sync operations;
- inspecting or checking an environment directly.

Prefer project commands (`uv add`, `uv remove`, `uv lock`, `uv sync`) for projects with `pyproject.toml` and `uv.lock`.

## Compatibility caveats

uv is pip-compatible, not pip-identical. Current docs call out differences around:

- config files and environment variables;
- pre-release handling;
- packages on multiple indexes and package priority;
- PEP 517 build isolation and build constraints;
- transitive URL dependencies;
- default virtual-environment requirements;
- resolution strategy;
- `pip check` behavior;
- unsupported or different options such as `--user` install scheme behavior;
- binary enforcement, manylinux compatibility, bytecode compilation;
- strict metadata/spec validation;
- registry authentication;
- egg support;
- `pip compile` defaults;
- `requires-python` handling;
- package name normalization.

If exact pip parity matters, check the compatibility page before making promises.

## Subcommand guide

| Command | Use for | Risk |
|---|---|---|
| `uv pip install` | Install packages into an environment | Mutates target environment; confirm target. |
| `uv pip uninstall` | Remove packages from an environment | Destructive; confirm target. |
| `uv pip sync` | Sync environment to requirements | Destructive: removes packages not in input; ask first. |
| `uv pip compile` | Compile requirements/constraints to pinned output | Mutates output file if writing; review upgrades. |
| `uv pip freeze` | Emit installed packages | Read-only. |
| `uv pip list` | List installed packages | Read-only. |
| `uv pip show` | Show package metadata | Read-only. |
| `uv pip tree` | Show dependency tree | Read-only. |
| `uv pip check` | Verify installed packages have compatible deps | Read-only check. |

## Requirements, constraints, and lock-like outputs

- `uv pip compile requirements.in -o requirements.txt` produces pinned requirements output.
- Use constraints to limit versions without declaring top-level requirements.
- Use build constraints when build dependencies need separate constraints.
- Use overrides only when deliberately forcing transitive versions; document why.
- Use upgrade flags intentionally for full or package-specific upgrades.

For uv projects, do not substitute `uv pip compile/sync` for `uv lock/sync` unless maintaining exported requirements is the goal.

## Installing and removing packages

`uv pip install` supports normal requirement specifiers, editable packages, local files, wheels/sdists, requirements files, constraints, dependency groups, indexes, and environment targeting. `uv pip uninstall` removes installed packages from the target environment.

Always identify the target environment first. If no target is clear, create or select a venv explicitly; see `virtual-environments.md`.

## Inspection and verification

Use these read-only commands before making environment changes:

```bash
uv pip list
uv pip show <package>
uv pip tree
uv pip check
uv pip freeze
```

## Indexes and auth

`uv pip` can use pip-compatible index flags as well as uv configuration. For private indexes, certificates, credentials, or multiple indexes, read `indexes-auth.md`. Avoid echoing tokens or embedding secrets in command examples.

## Destructive sync warning

`uv pip sync` is intentionally environment-converging: it can remove anything not represented by the requirements inputs. Before suggesting or running it, state the target environment and the files that define desired state, and ask for confirmation.

## Cross-links

- Standalone envs and activation: `virtual-environments.md`.
- uv project alternative: `projects.md` and `locking-resolution.md`.
- Indexes/auth: `indexes-auth.md`.
- Python selection: `python-versions.md`.
