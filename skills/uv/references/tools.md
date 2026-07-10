# Tools and uvx

Read this for running and installing Python CLI tools with uv. This is the `pipx`-style surface.

## Execution vs installation

- Use `uvx <command>` or `uv tool run <command>` for temporary execution. `uvx` is an alias for `uv tool run`.
- Use `uv tool install <package>` for persistent user-wide installation of executables.
- Do not install persistently when the user only asked to run a command once.
- Do not add a tool to a project dependency list unless it belongs to that project workflow.

## Tool environments

uv creates isolated tool environments. Persistent installed tools live outside the current project, so they do not modify the project's `.venv`, `pyproject.toml`, or `uv.lock`. Tool cache/environment details still affect the user's machine, so ask before persistent installs, upgrades, or uninstalls.

## Subcommand guide

| Command | Use for | Risk |
|---|---|---|
| `uvx <command>` | Run a tool temporarily | May download packages and execute code; confirm untrusted tools. |
| `uv tool run <command>` | Same temporary execution surface as `uvx` | Same as above. |
| `uv tool install <package>` | Install executables persistently | Mutates user tool directory/PATH expectations; ask first. |
| `uv tool upgrade <name>` | Upgrade installed tools | Mutates user tools; check current docs for preview/stability if exact behavior matters. |
| `uv tool list` | List installed tools | Read-only. |
| `uv tool uninstall <name>` | Remove installed tools | Destructive; ask first. |
| `uv tool update-shell` | Ensure shell can find tool executables | Mutates shell/PATH setup; ask first. |
| `uv tool dir` | Show tool installation directory | Read-only. |

## Package names, versions, extras, and sources

Tool command names do not always match package names. Use tool options to specify the package when needed, such as running an executable from a package with a different name.

Common needs:

- request a specific tool version;
- request extras;
- use Git/URL/path/index sources;
- include additional dependencies or plugins;
- install executables from additional packages.

Examples to adapt, not run blindly:

```bash
uvx ruff --version
uv tool run --from httpie http --help
uv tool install ruff
uv tool upgrade ruff
uv tool uninstall ruff
```

For private indexes or authenticated sources, read `indexes-auth.md` first.

## Additional dependencies and plugins

Some tools need plugins or companion packages. Use uv's additional dependency support instead of polluting a user project. Document why the plugin is needed and whether it should be temporary (`uvx` / `uv tool run`) or persistent (`uv tool install` with extra dependencies).

## Python version selection

Tools can request Python versions. Use this when a tool requires a specific Python or when reproducing behavior across machines. Cross-check with `python-versions.md` for managed/system Python policy.

## Executables and overwrite behavior

A package can expose multiple executables, and executable names can collide. Before persistent installation:

1. Check whether a command already exists.
2. Explain what executable name will be installed.
3. Ask before overwriting or changing shell lookup behavior.

Legacy Windows scripts can have special behavior; check current docs for Windows-specific instructions.

## Relationship to `uv run`

Use `uv run` for commands inside a project or script context. Use `uvx` / `uv tool run` for user-level or one-off CLI tools independent of a project.

## Safety rules

Ask before:

- `uv tool install`, `uv tool upgrade`, `uv tool uninstall`, or `uv tool update-shell`;
- overwriting existing executables;
- executing untrusted packages;
- configuring private indexes or credentials;
- changing persistent tool Python versions or plugin sets.
