# Configuration

Read this for uv configuration files, project configuration, settings, environment variables, `.env` files, and where a setting should live. The settings and environment references are large; use this file for routing and consult official docs for exact setting names and value shapes.

## Configuration locations and precedence

uv configuration can come from:

- project files such as `pyproject.toml` under `tool.uv` and project metadata sections;
- workspace/project configuration;
- `uv.toml` configuration files;
- user/system configuration directories;
- environment variables such as `UV_*`;
- command-line flags, which usually override persistent config for a single invocation.

Prefer project-scoped config for behavior that should travel with the repository. Prefer user/env config for machine-specific paths, credentials, mirrors, proxies, and CI secrets.

## Environment variable files

uv can load environment variable files and has controls such as `UV_ENV_FILE` and `UV_NO_ENV_FILE`. Use `.env` behavior for runtime/project convenience, but do not put secrets in committed files. Confirm whether the repo already has `.env`, `.env.example`, or secret-management conventions.

## Pip-interface configuration

The pip-compatible interface has configuration differences and compatibility caveats. For raw venv / requirements workflows, read `pip-interface.md` before applying project-oriented assumptions.

## Project configuration surfaces

Project docs cover:

- Python version requirement;
- command-line, graphical, and plugin entry points;
- build systems;
- project packaging;
- project environment path;
- build isolation, augmented build dependencies, and disabling build isolation;
- editable mode;
- conflicting dependencies;
- limited and required resolution environments.

Use `projects.md`, `dependencies.md`, `locking-resolution.md`, and `build-publish.md` for feature-specific guidance before changing these settings.

## Common high-value settings

Common settings agents often need to recognize:

- indexes and sources: `index`, `default-index`, `extra-index-url`, `find-links`, `sources`, `no-sources`, `index-strategy`;
- auth and TLS: `keyring-provider`, `native-tls`, `system-certs`, `allow-insecure-host`;
- reproducibility: `exclude-newer`, `exclude-newer-package`, `required-environments`, `environments`, `fork-strategy`;
- dependency policy: `constraint-dependencies`, `override-dependencies`, `build-constraint-dependencies`, `conflicts`, `default-groups`, dependency groups;
- Python policy: `python-downloads`, Python install mirrors, `python-preference`, managed/system behavior;
- cache/storage: `cache-dir`, `no-cache`, link mode;
- build/publish: build backend settings, config settings, publish/check URLs, trusted publishing;
- preview/compatibility: `preview`, required uv version;
- network/CI: proxies, offline mode, concurrency, retries/timeouts.

Do not attempt to memorize the exhaustive reference. Search `reference/settings` and `reference/environment` for exact names when making edits.

## Environment variables

The environment reference includes many `UV_*` variables, including cache/config paths, indexes, credentials, Python downloads, lock/sync controls (`UV_LOCKED`, `UV_FROZEN`, `UV_NO_SYNC`), offline/preview controls, and provider-specific tokens/endpoints.

Secret-handling rule: never print token values, and prefer CI secret stores or credential providers over committed config.

## Where to put a change

- **Repo-wide reproducible behavior**: project `pyproject.toml` / workspace config.
- **One command**: CLI flag.
- **CI secret or endpoint**: environment variable or CI secret manager.
- **User preference**: user config or shell environment.
- **Private index package mapping**: project config when it is part of dependency correctness; credentials outside committed config.

## Cross-links

- Indexes/auth: `indexes-auth.md`.
- Dependencies and groups: `dependencies.md`.
- Locking/resolution: `locking-resolution.md`.
- Cache/storage: `cache-storage.md`.
- Projects/build: `projects.md`, `build-publish.md`.
