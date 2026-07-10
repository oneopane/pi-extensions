# Python versions

Read this for uv-managed Python interpreters, system interpreter discovery, project Python pinning, and `uv python ...` commands. Ask before installing, upgrading, uninstalling, or changing shell setup.

## Managed vs system Python

uv can use:

- **managed Python installations** downloaded and maintained by uv;
- **system Python installations** already present on the machine.

By default, uv discovers installed Python versions and can automatically download managed versions when needed. Control this with settings/flags such as managed-only, no-managed, and no-download behavior (`UV_MANAGED_PYTHON`, `UV_NO_MANAGED_PYTHON`, `UV_PYTHON_DOWNLOADS`, `UV_NO_PYTHON_DOWNLOADS` as exposed by commands). Use managed Python when reproducibility and automatic installation matter; use system Python when the user's OS, corporate image, pyenv/asdf/mise setup, or distro packaging must remain authoritative.

## Requesting a version

uv accepts version requests by version, implementation, and variant, depending on command context. Common forms include exact versions (`3.12.4`), major/minor (`3.12`), implementation-prefixed requests (`cpython@3.12`, `pypy@3.10` where supported), and project files.

Version files:

- `.python-version` records the requested project/default interpreter.
- `uv python pin <request>` writes or updates the project Python request.
- Commands using a project consider the project requirement and lock/sync context.

## Subcommand guide

| Command | Use for | Notes / risk |
|---|---|---|
| `uv python list` | Show available and installed Python versions | Read-only; useful first diagnostic. |
| `uv python install [request]` | Install managed Python versions | Mutates uv's Python directory; ask first. Can install executable shims where documented. |
| `uv python upgrade` | Upgrade installed uv-managed Python versions | Mutating; ask first and consider project compatibility. |
| `uv python find [request]` | Print the path to a matching Python executable | Read-only discovery; good for diagnostics and CI. |
| `uv python pin <request>` | Pin project Python via `.python-version` | Mutates project files; inspect project first. |
| `uv python dir` | Show uv's managed Python installation directory | Read-only. |
| `uv python uninstall <request>` | Remove uv-managed Python versions | Destructive; ask first and check projects depending on it. |
| `uv python update-shell` | Update shell integration for Python executables | Mutates shell/PATH setup; ask first. |

## Installing and upgrading

Use `uv python install` for uv-managed interpreters. Use `uv python list` before installation to inspect available versions and installed state. Use `uv python upgrade` only after confirming the user wants managed interpreters updated; this may affect future `uv run`, `uv sync`, and venv creation.

For reinstall/repair cases, check current install-python docs for the exact flag or workflow rather than guessing.

## Project pinning vs discovery

- Use `uv python pin` when the project should remember a Python requirement in `.python-version`.
- Use `uv python find` when a path is needed without changing the project.
- Use `uv run --python <request>` or related command-level Python options for one-off command execution instead of changing a project pin.

## Variants and implementations

Current docs cover these Python surfaces; include them when relevant and verify exact request syntax in current help before giving commands:

- CPython distributions;
- PyPy distributions;
- Pyodide distributions;
- free-threaded Python variants;
- debug Python variants;
- Python pre-releases;
- transparent x86_64 emulation on aarch64 where supported;
- Windows registry registration behavior.

GraalPy support can vary by uv release and managed distribution availability. If a user requests GraalPy specifically, check current uv docs/help before claiming support.

## CI and platform gotchas

- In CI, choose whether automatic downloads are allowed. If not, set no-download behavior and preinstall Python.
- On architecture-emulated systems, check whether uv is selecting an emulated interpreter intentionally.
- On Windows, remember registry behavior can affect interpreter discovery outside uv.
- On systems with pyenv/asdf/mise or OS package-managed Python, decide explicitly whether uv-managed or system-managed interpreters should win.

## Safety rules

Ask before:

- `uv python install`, `uv python upgrade`, `uv python uninstall`, or `uv python update-shell`;
- changing `.python-version` in a user project;
- enabling automatic downloads on restricted networks;
- changing managed/system preference globally.
