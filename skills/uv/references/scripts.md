# Scripts

Read this for standalone Python files run by uv, especially PEP 723 inline metadata. Use script workflows when the user has one file or a small one-off task and does not need a full project.

## When to choose scripts

Use scripts when:

- the user wants to run a single `.py` file;
- dependencies belong to that script, not a reusable package;
- a project would be unnecessary overhead;
- reproducibility should travel with the file.

Use projects instead when there are multiple modules, package metadata, tests, builds, or workspace membership.

## Running scripts

- `uv run script.py` runs a script without needing the user to manually create a virtual environment.
- `uv run --with <requirement> script.py` runs with extra one-off dependencies.
- `uv run --python <request> script.py` requests a Python version for that run.
- If a script has inline metadata, uv uses it to resolve dependencies and Python requirements.

Do not add dependencies to a project when the task is clearly a standalone script.

## PEP 723 inline metadata

uv supports inline script metadata blocks shaped like:

```python
# /// script
# requires-python = ">=3.12"
# dependencies = [
#   "requests<3",
#   "rich",
# ]
# ///
```

Keep the block at the top of the script and preserve comments/imports around it carefully. Ask before rewriting user script metadata.

## Managing script dependencies

- `uv add --script script.py <requirement>` adds a dependency to the script metadata.
- `uv remove --script script.py <name>` removes a dependency from script metadata.
- Use these commands instead of manual metadata edits for ordinary add/remove operations.
- Manual edits are reasonable for complex metadata restructuring or when the user asks for a precise patch.

## Creating and executable scripts

For new standalone scripts, create the `.py` file and run it with `uv run`. For executable scripts, use a shebang such as `#!/usr/bin/env -S uv run` when appropriate for the user's platform/shell. On Windows, check current uv docs for legacy script behavior before giving platform-specific instructions.

## Alternative indexes and auth

Inline metadata can include uv configuration such as alternate indexes. Treat this as supply-chain sensitive:

- use placeholders for private URLs/tokens;
- read `indexes-auth.md` before configuring private indexes;
- avoid printing credentials;
- explain index priority and dependency-confusion risks.

## Locking and reproducibility

uv can lock script dependencies and improve reproducibility. Use this when scripts are shared, used in CI, or expected to be deterministic. Current docs cover:

- script dependency locking;
- `exclude-newer` style constraints for time-bounded resolution;
- Python version requirements via `requires-python`;
- indexes and sources embedded in script metadata.

Prefer a script lock when a single-file script needs repeatable dependencies but a full project is still unnecessary.

## Python versions and GUI scripts

- Use `requires-python` in metadata for persistent requirements.
- Use `uv run --python <request>` for one-off execution.
- For GUI scripts and platform-specific launch behavior, check current docs and be explicit about OS assumptions.

## Safety rules

Ask before:

- modifying script inline metadata;
- adding alternate indexes or sources;
- writing lock files next to user scripts;
- adding executable bits or shebang behavior;
- running scripts with side effects.

## Cross-links

- Python selection: `python-versions.md`.
- Indexes/auth: `indexes-auth.md`.
- Locking and reproducibility: `locking-resolution.md`.
- Project-vs-script decision: `overview.md`.
