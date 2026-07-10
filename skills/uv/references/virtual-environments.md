# Virtual environments

Read this for standalone virtual environments and `uv venv`. For uv-managed projects, prefer the project `.venv` managed by `uv run` / `uv sync`; see `projects.md`.

## Creating environments

- `uv venv` creates a virtual environment, defaulting to `.venv` in the current directory.
- `uv venv <path>` creates an environment at a specific path.
- Use `uv venv --python <request>` or related Python-selection options when a specific interpreter is required.

Ask before creating environments in a user repository if the path or naming is not obvious.

## Activation and execution

After creation, users can activate the venv with their shell's activation script, or run commands by targeting the environment with uv/pip-compatible commands. Activation is shell-specific; do not assume POSIX shell on Windows.

Common shell patterns to describe only when appropriate:

```bash
source .venv/bin/activate      # POSIX shells
.venv\\Scripts\\activate       # Windows cmd-style path concept; verify shell-specific command
```

Prefer `uv run` for uv projects because it manages the project environment automatically.

## Relationship to `uv pip`

`uv pip` operates on a target environment. It can discover environments from:

- an active virtual environment;
- a `.venv` in the current or parent directory;
- explicit environment/interpreter options.

Before using mutating `uv pip` commands, identify the environment that will be changed. If ambiguous, stop and ask or make the target explicit.

## Standalone venv vs project `.venv`

Use a standalone venv when:

- the user is maintaining a legacy requirements workflow;
- the task is environment experimentation, not project metadata management;
- another tool owns project metadata;
- the user explicitly asks for a venv.

Use project `.venv` when:

- `pyproject.toml` / `uv.lock` should be the source of truth;
- dependencies should be added with `uv add` / `uv remove`;
- workspace/project sync behavior matters.

## Python selection

Use `python-versions.md` for managed/system interpreter policy. For venv creation, choose a Python request deliberately and avoid triggering managed downloads on restricted machines without confirmation.

## Cleanup

Deleting a virtual environment is usually safe for source files but destructive to installed packages and local environment state. Ask before deleting `.venv` or any named environment. Prefer diagnosing with read-only inspection first:

```bash
uv pip list
uv pip check
uv pip tree
```

## Safety rules

Ask before:

- creating a venv in a repo when path is unclear;
- deleting or recreating `.venv`;
- running `uv pip install`, `uv pip uninstall`, or `uv pip sync` against an environment;
- changing activation or shell startup behavior;
- enabling Python downloads or using a managed interpreter on restricted systems.

## Cross-links

- pip-compatible commands: `pip-interface.md`.
- Project-managed `.venv`: `projects.md`.
- Python interpreter selection: `python-versions.md`.
- Locking and reproducibility: `locking-resolution.md`.
