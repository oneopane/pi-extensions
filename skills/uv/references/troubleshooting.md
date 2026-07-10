# Troubleshooting and policies

Read this before deleting lockfiles, recreating environments, cleaning caches, or changing index/auth settings. Diagnose conservatively and collect reproducible evidence.

## Triage decision tree

1. **Identify the failing surface**: project lock/sync/run, script, tool/uvx, `uv pip`, Python discovery/install, build, publish, index/auth, cache, or quality/audit.
2. **Capture exact context**: command, full error, uv version, OS/platform, Python request/version, project files, lockfile state, active venv, config/env vars that affect uv.
3. **Inspect before mutating**: use read-only commands such as `uv --version`, `uv python list`, `uv python find`, `uv tree`, `uv pip check`, `uv cache dir`, `uv cache size`.
4. **Narrow scope**: determine whether the failure reproduces in a temp project, clean venv, Docker image, or with `--locked`/`--frozen`/`--offline` changes.
5. **Apply the least destructive fix** and ask before environment deletion, cache cleaning, auth changes, or lockfile regeneration.

## Common failure classes

| Class | Checks | References |
|---|---|---|
| Resolution/lock conflict | markers, Python constraints, extras/groups, sources, indexes, constraints/overrides | `locking-resolution.md`, `dependencies.md` |
| Sync/environment issue | target env, exact vs inexact sync, active venv, `.venv`, editable installs | `projects.md`, `virtual-environments.md` |
| Python discovery/install | managed vs system preference, `.python-version`, downloads disabled, architecture/Windows registry | `python-versions.md` |
| Build failure | missing command/header/library/module, old build dependency, platform/Python incompatibility | this file, `build-publish.md` |
| Index/auth | private index priority, credentials, TLS, dependency confusion, provider outage | `indexes-auth.md` |
| Cache/stale build | local/dynamic metadata, stale built wheel, disk pressure | `cache-storage.md` |
| Publish/release | artifact name/version/index, credentials, attestations | `build-publish.md` |

## Build failure triage

Official troubleshooting highlights:

- Recognize whether the failure is from building a source distribution.
- Confirm whether the failure is uv-specific or reproduces with another frontend/tool.
- Common build failures include missing commands, headers/libraries, importable modules, old package/build dependency versions, unused-platform packages, unsupported Python versions, and platform-specific packages.
- Fix root causes with system dependencies, build constraints, dependency metadata, Python/platform markers, or package/source selection rather than blindly clearing caches.

## Reproducible example checklist

Collect:

- exact `uv` command and full output;
- `uv --version`;
- OS/platform/container image;
- Python version/request and `uv python find` output when relevant;
- minimal `pyproject.toml`, `uv.lock`, requirements, or script metadata;
- index/source configuration with secrets redacted;
- environment variables that affect uv, with secret values redacted;
- whether the issue reproduces in a fresh temp directory or Docker image.

Strategies from docs include Docker images, standalone scripts, and minimal Git repositories.

## Policy notes

- Platform support docs cover supported Linux, Windows, and macOS versions.
- Python policy docs cover supported Python versions and implementations.
- Versioning policy docs cover uv crate, cache, and lockfile versioning.

When a bug report or diagnosis depends on support policy, check these pages and avoid assuming old platforms/Python versions are supported.

## Stop-and-ask scenarios

Ask before:

- deleting `.venv`, `uv.lock`, requirements outputs, or cache directories;
- running `uv cache clean`;
- running exact `uv sync` / `uv pip sync` that can remove packages;
- changing credentials, auth storage, indexes, or TLS settings;
- publishing or republishing artifacts;
- enabling insecure hosts or disabling certificate verification.

## Cross-links

- Locking/resolution: `locking-resolution.md`.
- Cache/storage: `cache-storage.md`.
- Indexes/auth: `indexes-auth.md`.
- Python versions: `python-versions.md`.
- Projects and venvs: `projects.md`, `virtual-environments.md`.
