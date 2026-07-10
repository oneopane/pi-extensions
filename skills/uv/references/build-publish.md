# Build and publish

Read this for package distributions, uv's build backend, and publishing. Building is usually safe; publishing is credentialed and high-impact. Require explicit user confirmation before any upload or credential use.

## Build workflow

- `uv build` builds source distributions and wheels for a project.
- Use it from a prepared project with correct metadata, version, license/readme, dependencies, and build system.
- Build constraints can constrain packages used while building.
- Some projects may configure protection to prevent publishing to PyPI.

Recommended build-only flow:

1. Inspect `pyproject.toml`, project layout, version, and build backend.
2. Ensure the working tree state is understood.
3. Build distributions with `uv build` only after the user approves any generated artifacts.
4. Inspect the contents/names of `dist/*` before publishing.

## uv build backend

uv can act as a build backend. Current docs cover:

- choosing a build backend;
- using the uv build backend;
- bundled build backend behavior;
- modules;
- namespace packages;
- stub packages;
- file inclusion and exclusion rules, including include/exclude syntax.

Use backend configuration when the project should build packages through uv rather than another backend such as Hatchling, setuptools, Flit, or Poetry core. Do not migrate build backends casually; build backend changes affect distribution contents.

## Package preparation checklist

Before building for release, verify:

- package name and version;
- included modules/packages and package data;
- `requires-python` and dependencies;
- README/license metadata;
- build backend configuration;
- no unintended files included/excluded;
- tests or smoke imports pass;
- changelog/release notes if the project uses them.

Use `uv version` for project version updates only after confirming the desired version change.

## Publishing

- `uv publish` uploads distributions to a package index.
- Publishing needs index selection and credentials/tokens.
- Check current docs for exact options, attestations, check URLs, trusted publishing, or test-index patterns before giving final commands.
- Use placeholders for tokens and never echo secrets.

Publishing safety gate:

> Do not run `uv publish` unless the user explicitly confirms the target index, package name, version, artifact files, and credentials/trusted-publishing mechanism.

## Release flow

1. Confirm target index: PyPI, TestPyPI, private index, or other configured repository.
2. Confirm credentials/auth method; read `indexes-auth.md`.
3. Confirm clean/intended worktree and version.
4. Build: `uv build`.
5. Inspect artifacts in `dist/`.
6. Optionally verify install from local artifact in a temporary environment.
7. Publish only after explicit confirmation.
8. Verify package page or install from the target index.

## Attestations

Current package docs include uploading attestations with a package. Treat attestations as release/signing metadata: check current docs and the project's release policy before enabling or requiring them.

## Cross-links

- Project version and project files: `projects.md`.
- Dependencies/build dependencies: `dependencies.md`.
- Indexes, credentials, certificates: `indexes-auth.md`.
- Reproducibility and exports: `locking-resolution.md`.

## Stop conditions

Stop before:

- publishing/uploading artifacts;
- printing or storing real tokens;
- changing build backend without user approval;
- changing package version without user approval;
- adding package metadata or distribution packaging outside the skill's planned scope.
