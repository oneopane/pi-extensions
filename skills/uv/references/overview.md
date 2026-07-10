# Overview and feature map

Docs snapshot: 2026-06-10. Latest uv release observed during skill creation: `0.11.20` published 2026-06-10. Treat version-specific details as a snapshot; check the official docs when exact flags or preview behavior matter.

uv is an extremely fast Python package and project manager. It covers workflows traditionally handled by `pip`, `pip-tools`, `pipx`, `poetry`, `pyenv`, `twine`, and `virtualenv`, but command choice matters.

## Command family map

| Family | Commands | Use for | Read next |
|---|---|---|---|
| Project | `uv init`, `uv run`, `uv add`, `uv remove`, `uv sync`, `uv lock`, `uv tree`, `uv export`, `uv version` | Normal `pyproject.toml`/`uv.lock` application or library work | `projects.md`, `dependencies.md`, `locking-resolution.md` |
| Workspace | `uv workspace metadata`, `uv workspace dir`, `uv workspace list` | Multi-package projects sharing a workspace lockfile | `workspaces.md` |
| Script | `uv run script.py`, `uv add --script`, `uv remove --script` | Standalone Python files with inline dependency metadata | `scripts.md` |
| Tool / uvx | `uvx`, `uv tool run/install/upgrade/list/uninstall/update-shell/dir` | Temporary or user-wide CLI tools, replacing many `pipx` workflows | `tools.md` |
| Python | `uv python list/install/upgrade/find/pin/dir/uninstall/update-shell` | Python interpreter discovery, installation, and project pinning | `python-versions.md` |
| pip-compatible | `uv pip compile/sync/install/uninstall/freeze/list/show/tree/check` | Raw virtualenvs, requirements files, and legacy pip-style workflows | `pip-interface.md`, `virtual-environments.md` |
| Virtualenv | `uv venv` | Standalone virtual environments, separate from project-managed `.venv` | `virtual-environments.md` |
| Build/publish | `uv build`, `uv publish` | Build distributions and upload them to indexes | `build-publish.md`, `indexes-auth.md` |
| Auth | `uv auth login/logout/token/dir` | Credentials for package indexes and other authenticated sources | `indexes-auth.md` |
| Cache | `uv cache clean/prune/dir/size` | Cache inspection and cleanup | `cache-storage.md` |
| Quality | `uv format`, `uv check`, `uv audit` | Formatting, type checks, and dependency vulnerability/status audits | `quality-audit.md` |
| Self/help | `uv self update/version`, `uv generate-shell-completion`, `uv help` | uv installation management, completion, and built-in help | `installation.md` |

## Command-selection decision tree

1. **Is there a `pyproject.toml` or should this be a real project?** Use project commands. Inspect `pyproject.toml`, `uv.lock`, `.python-version`, and workspace config before changing anything.
2. **Is it a single standalone `.py` file?** Use script workflows (`uv run`, PEP 723 metadata, `uv add --script`) instead of creating a project unless the user wants one.
3. **Is the user trying to run a CLI tool such as `ruff`, `pytest`, or `black` without adding it to a project?** Use `uvx` / `uv tool run` for one-off execution, or `uv tool install` for persistent user-wide installation.
4. **Is the task about installing or selecting Python itself?** Use `uv python ...`; use `uv python pin` for project interpreter requirements and `uv python install` for managed interpreters.
5. **Is the user maintaining requirements files or a raw virtual environment?** Use `uv pip` and `uv venv`; do not substitute project commands unless migrating to a uv project is in scope.
6. **Is the task about publishing or credentials?** Read `build-publish.md` and `indexes-auth.md`; require explicit confirmation before upload or auth-state changes.
7. **Is the task about debugging?** Start with `troubleshooting.md`; inspect before deleting lockfiles, recreating environments, or cleaning caches.

## Default agent policy

- Prefer high-level uv project commands over manual `pyproject.toml` edits when uv can express the change.
- Prefer project commands over `uv pip` for uv-managed projects.
- Explain mutations before suggesting commands that write lockfiles, sync environments, install interpreters/tools, update shells/PATH, change credentials, clean caches, or publish packages.
- Use temp directories for experiments; do not run mutating uv commands in the user's repository as validation without confirmation.

## Preview features

Preview features require opt-in (`--preview`, `UV_PREVIEW`, or `preview = true` in config). They are explicitly not stable: names, behavior, and outputs can change. Before relying on a preview feature, check the current docs and call out the instability in the recommendation.
