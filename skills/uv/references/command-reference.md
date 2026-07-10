# Command reference index

Docs snapshot: 2026-06-10. This table maps current uv CLI command families and subcommands to the reference file that owns agent guidance. Risk markers: **RO** read-only/inspection, **M** mutates files/environments/cache/auth/PATH, **D** destructive/removes/uploads/security-sensitive.

| Command | Purpose | Owner | Risk |
|---|---|---|---|
| `uv` | Top-level CLI and global options | `overview.md`, `configuration.md` | RO |
| `uv auth` | Authentication command family | `indexes-auth.md` | M/D |
| `uv auth login` | Store credentials for a service/index | `indexes-auth.md` | M/D |
| `uv auth logout` | Remove stored credentials | `indexes-auth.md` | D |
| `uv auth token` | Show credentials/tokens | `indexes-auth.md` | D |
| `uv auth dir` | Show credential directory | `indexes-auth.md` | RO |
| `uv run` | Run commands/scripts in project or script environments | `projects.md`, `scripts.md` | M |
| `uv init` | Create a project | `projects.md` | M |
| `uv add` | Add/update project dependencies | `dependencies.md` | M |
| `uv remove` | Remove project dependencies | `dependencies.md` | M |
| `uv version` | Read/update project version | `projects.md` | M |
| `uv sync` | Sync project environment from lockfile | `projects.md`, `locking-resolution.md` | D |
| `uv lock` | Update/create project lockfile | `locking-resolution.md` | M |
| `uv export` | Export lockfile to other formats | `locking-resolution.md` | M |
| `uv tree` | Show dependency tree | `projects.md` | RO |
| `uv format` | Format/check Python formatting with Ruff | `quality-audit.md` | M |
| `uv check` | Type-check/project checks with ty | `quality-audit.md` | RO/M |
| `uv audit` | Audit dependencies and package statuses | `quality-audit.md` | RO/M |
| `uv tool` | Tool command family | `tools.md` | M |
| `uv tool run` / `uvx` | Run tools temporarily | `tools.md` | M |
| `uv tool install` | Install tool executables persistently | `tools.md` | M |
| `uv tool upgrade` | Upgrade installed tools | `tools.md` | M |
| `uv tool list` | List installed tools | `tools.md` | RO |
| `uv tool uninstall` | Remove installed tools | `tools.md` | D |
| `uv tool update-shell` | Update shell/PATH for tools | `tools.md` | M/D |
| `uv tool dir` | Show tool directory | `tools.md` | RO |
| `uv python` | Python command family | `python-versions.md` | M |
| `uv python list` | List available/installed Python versions | `python-versions.md` | RO |
| `uv python install` | Install managed Python versions | `python-versions.md` | M |
| `uv python upgrade` | Upgrade managed Python versions | `python-versions.md` | M |
| `uv python find` | Find a Python executable | `python-versions.md` | RO |
| `uv python pin` | Write/update `.python-version` | `python-versions.md` | M |
| `uv python dir` | Show managed Python directory | `python-versions.md` | RO |
| `uv python uninstall` | Remove managed Python versions | `python-versions.md` | D |
| `uv python update-shell` | Update shell/PATH for Python executables | `python-versions.md` | M/D |
| `uv pip` | pip-compatible command family | `pip-interface.md` | M/D |
| `uv pip compile` | Compile requirements to pinned output | `pip-interface.md`, `locking-resolution.md` | M |
| `uv pip sync` | Sync environment to requirements | `pip-interface.md`, `locking-resolution.md` | D |
| `uv pip install` | Install packages into target environment | `pip-interface.md` | M |
| `uv pip uninstall` | Remove packages from target environment | `pip-interface.md` | D |
| `uv pip freeze` | Emit installed packages | `pip-interface.md` | RO |
| `uv pip list` | List installed packages | `pip-interface.md` | RO |
| `uv pip show` | Show package metadata | `pip-interface.md` | RO |
| `uv pip tree` | Show installed dependency tree | `pip-interface.md` | RO |
| `uv pip check` | Check installed dependency consistency | `pip-interface.md` | RO |
| `uv venv` | Create standalone virtual environments | `virtual-environments.md` | M |
| `uv build` | Build source/wheel distributions | `build-publish.md` | M |
| `uv publish` | Upload distributions to an index | `build-publish.md`, `indexes-auth.md` | D |
| `uv workspace` | Workspace command family | `workspaces.md` | RO |
| `uv workspace metadata` | Show workspace metadata | `workspaces.md` | RO |
| `uv workspace dir` | Show workspace root | `workspaces.md` | RO |
| `uv workspace list` | List workspace members | `workspaces.md` | RO |
| `uv cache` | Cache command family | `cache-storage.md` | M/D |
| `uv cache clean` | Remove cache entries | `cache-storage.md` | D |
| `uv cache prune` | Remove unused cache entries | `cache-storage.md` | M |
| `uv cache dir` | Show cache directory | `cache-storage.md` | RO |
| `uv cache size` | Show cache size | `cache-storage.md` | RO |
| `uv self` | uv self-management family | `installation.md` | M |
| `uv self update` | Update uv self-managed install | `installation.md` | M |
| `uv self version` | Show self-managed uv version | `installation.md` | RO |
| `uv generate-shell-completion` | Print shell completion script | `installation.md` | RO/M |
| `uv help` | Show help | `installation.md`, `overview.md` | RO |

## Unmapped command policy

If a future uv release adds a command not listed here, update this table and either map it to an existing reference or add a new reference before relying on it.
