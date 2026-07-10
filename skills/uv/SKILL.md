---
name: uv
description: Complete uv Python package and project manager guidance. Use for installing/managing Python versions, creating projects, adding/removing dependencies, locking/syncing, workspaces, scripts, uvx/tools, virtual environments, pip-compatible commands, requirements files, builds, publishing, package indexes, authentication, caching, configuration, audits, formatting, checks, integrations, and uv troubleshooting.
---

# uv

Use this skill as a routing guide for uv, the Python package and project manager. Read only the reference file(s) needed for the user's task.

## When to use this skill

Use for uv installation, Python version management, projects, dependencies, workspaces, scripts, tools/uvx, pip-compatible workflows, virtual environments, locking/syncing, builds, publishing, indexes/auth, cache, configuration, quality/audit commands, integrations, and troubleshooting.

## Topic map

- [Overview and command selection](references/overview.md)
- [Installation and self-management](references/installation.md)
- [Python versions](references/python-versions.md)
- [Projects](references/projects.md)
- [Dependencies](references/dependencies.md)
- [Workspaces](references/workspaces.md)
- [Scripts](references/scripts.md)
- [Tools and uvx](references/tools.md)
- [pip-compatible interface](references/pip-interface.md)
- [Virtual environments](references/virtual-environments.md)
- [Locking, resolution, and reproducibility](references/locking-resolution.md)
- [Build and publish](references/build-publish.md)
- [Package indexes and authentication](references/indexes-auth.md)
- [Cache and storage](references/cache-storage.md)
- [Configuration](references/configuration.md)
- [Quality, format, check, and audit](references/quality-audit.md)
- [Integrations](references/integrations.md)
- [Troubleshooting and policies](references/troubleshooting.md)
- [Command reference index](references/command-reference.md)

## Default workflow

1. Identify the uv surface the user needs, then read the matching reference.
2. Prefer high-level project commands (`uv init`, `uv add`, `uv remove`, `uv lock`, `uv sync`, `uv run`) for uv-managed projects.
3. Use `uv pip` only for raw virtual environments, legacy requirements workflows, or when the user explicitly asks for pip-compatible behavior.
4. Inspect project files before recommending changes: `pyproject.toml`, `uv.lock`, `.python-version`, workspace members, and existing config.
5. Explain which files, environments, credentials, caches, or published artifacts a command may change before suggesting it.

## Safety and scope

- Ask before running commands that install/update uv, mutate PATH/shell setup, install Python versions, sync environments, clean caches, change auth state, publish/upload artifacts, or delete/uninstall tools/interpreters.
- Do not print or echo credentials. Use placeholders in examples and prefer documented credential providers.
- Do not run mutating uv commands in a user's repository as validation unless the user explicitly approves; use a temporary directory for command experiments.
- Keep detailed uv documentation in `references/*.md`; keep this file as the concise router.
