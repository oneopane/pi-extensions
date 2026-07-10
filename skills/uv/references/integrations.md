# Integrations

Read this to route uv integration tasks to the right official page and feature reference. Keep provider setup details in the official docs; this file is a compact map.

## Integration matrix

| Integration | Use case | Relevant uv areas | Gotchas / read next |
|---|---|---|---|
| AWS Lambda | Deploy Lambda with Docker image or zip/layer; workspace support | projects, workspaces, Docker, build artifacts | Packaging shape matters; read official AWS Lambda guide before commands. |
| AWS CodeArtifact | Private index auth and publishing | indexes/auth, publish, keyring | Prefer token/keyring guidance; avoid printing tokens. |
| Azure Artifacts | Private index auth and publishing | indexes/auth, publish, keyring | Use Azure token or artifacts-keyring per docs. |
| Bazel | Use uv in Bazel builds | pip/lock, auth | Bazel owns much of environment execution; follow integration docs. |
| Coiled | Run uv-managed scripts on Coiled cloud | scripts, dependencies | Good match for PEP 723/script dependency metadata. |
| Dependabot | Dependency updates for uv | lockfiles, dependency cooldown | Configure cooldown/update behavior intentionally. |
| Docker | Container images and project/pip installs | projects, pip, cache, bytecode, non-editable installs | Pay attention to layer caching, `uv sync --no-editable`, and image choice. |
| FastAPI | App project migration and deployment | projects, run, Docker | Respect app server/deploy conventions. |
| GitHub Actions | CI install/setup/sync/cache/publish | installation, Python, cache, publish | Use official setup/cache patterns and secrets. |
| GitLab CI/CD | CI with uv image, cache, uv pip | installation, cache, pip | Cache keys should include lock/Python inputs. |
| Google Artifact Registry | Private index auth and publishing | indexes/auth, publish, keyring | Use Google token/keyring provider guidance. |
| JFrog Artifactory | Private index auth and publishing | indexes/auth, publish | Username/password or JWT; do not log credentials. |
| Jupyter | Project kernels, standalone tool, non-project env, VS Code | projects, tools, venv, pip | Choose project kernel vs standalone tool deliberately. |
| marimo | Standalone tool, inline script metadata, project/non-project notebooks | tools, scripts, projects | Notebooks can be scripts; choose metadata vs project deps. |
| pre-commit | Run uv in pre-commit hooks | tools, project commands | Keep hook environments and project deps distinct. |
| PyTorch | PyTorch indexes/backends/accelerators | indexes, optional deps, env markers, pip | Accelerator/index selection is platform-specific. |
| Renovate | uv.lock and inline script metadata updates | lockfiles, scripts, cooldown | Configure lockfile/script metadata updates deliberately. |

## General CI/container guidance

- Prefer `uv sync --locked` in CI for uv projects.
- Include Python version, `uv.lock`, and relevant config in cache keys.
- Use `uv cache prune --ci` where current docs recommend before saving cache.
- In Docker, structure layers so dependency resolution/install can be cached separately from source changes.
- Use non-editable installs in production images when appropriate.
- Store credentials in CI secrets or provider auth mechanisms, not committed config.

## Routing rules

- Private repository/index/provider auth: read `indexes-auth.md` first, then the provider page.
- Container/CI speed: read `cache-storage.md`, `locking-resolution.md`, and the CI/container page.
- Notebook/tool workflows: read `tools.md`, `scripts.md`, `projects.md`, or `virtual-environments.md` depending on environment ownership.
- Publishing through a provider: read `build-publish.md` plus provider auth docs.

## Cross-links

- Python versions: `python-versions.md`.
- Cache/storage: `cache-storage.md`.
- Indexes/auth: `indexes-auth.md`.
- Projects/workspaces/scripts/tools: `projects.md`, `workspaces.md`, `scripts.md`, `tools.md`.
