# Cache and storage

Read this for uv cache behavior, storage directories, and cleanup commands. Do not run cache-cleaning commands as validation on the user's machine.

## What uv caches

uv caches dependency data and artifacts to make subsequent operations faster and more reliable offline. Current docs describe caching for:

- registry and package metadata;
- pre-built wheels;
- wheels built from source;
- Git dependencies keyed by resolved commit;
- local archives and directory dependencies;
- dynamic metadata cases where cache invalidation may be needed.

Cache issues are possible, but do not assume cache corruption before checking indexes, Python requirements, lockfiles, and build errors.

## Cache commands

| Command | Use for | Risk |
|---|---|---|
| `uv cache dir` | Print cache directory | Read-only. |
| `uv cache size` | Show cache size | Read-only. |
| `uv cache prune` | Remove unused cache entries | Preferred routine cleanup; generally safe. |
| `uv cache prune --ci` | CI-oriented cleanup that preserves useful downloaded wheels while dropping locally-built wheels | Useful at end of CI cache-save steps. |
| `uv cache clean` | Remove all cache entries, or entries for a package | Destructive to performance/offline reuse; ask first. |

Prefer `uv cache prune` for routine cleanup. Reserve `uv cache clean` for explicit user requests or focused troubleshooting.

## Cache safety and concurrency

uv cache commands coordinate with other uv processes and have timeout behavior to avoid racing active operations. Avoid cleaning/pruning while another install/build/sync is running.

## Cache directory and versioning

Use `uv cache dir` to locate the cache. The cache is composed of versioned buckets, so uv can evolve cache layouts. Avoid manually editing cache internals unless the docs or a uv maintainer directs it.

## CI caching

For CI:

1. Cache uv's cache directory between runs if the CI environment allows it.
2. Run `uv cache prune --ci` before saving caches when recommended by current docs.
3. Include lockfiles and Python version inputs in cache keys.
4. Do not cache project `.venv` blindly across incompatible Python/platform/lockfile changes.

## Storage directories

uv's storage reference covers directories for:

- temporary files;
- dependency cache;
- persistent data;
- configuration;
- executables;
- managed Python versions;
- Python executable shims;
- tools and tool executables;
- the uv executable;
- project virtual environments;
- script virtual environments.

Use storage docs when diagnosing where uv wrote data or when planning cleanup. Be explicit about user-level vs project-level data.

## Troubleshooting decision rules

Consider cache cleanup when:

- a package was rebuilt incorrectly from local/dynamic metadata;
- a locally-built wheel is stale;
- cache size is causing disk pressure;
- uv errors point specifically at cache entries.

Prefer this order:

1. Inspect error and target package/source.
2. Check `uv cache dir` / `uv cache size`.
3. For one package, consider `uv cache clean <package>` after confirmation.
4. For routine cleanup, use `uv cache prune`.
5. Use full `uv cache clean` only after explicit confirmation.

## Cross-links

- Troubleshooting: `troubleshooting.md`.
- Configuration and environment variables: `configuration.md`.
- Python/tool storage: `python-versions.md`, `tools.md`.
