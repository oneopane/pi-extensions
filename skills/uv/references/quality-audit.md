# Quality, format, check, and audit

Read this for uv's project quality commands: `uv format`, `uv check`, and `uv audit`.

## Command summary

| Command | Purpose | Mutability / caveats |
|---|---|---|
| `uv format` | Format Python code in the project using Ruff formatter behavior | Mutates files by default. Use `--check` or `--diff` for read-only review. |
| `uv check` | Run project checks; currently type-checks Python code using ty | May sync/install dependencies needed for the project unless constrained by flags. |
| `uv audit` | Audit project dependencies for known vulnerabilities and adverse statuses such as deprecation or quarantine | May need index/network/audit data. Scope depends on extras/groups selection. |

## `uv format`

By default, `uv format` formats all Python files in the project and behaves like running `ruff format` at the project root. Use:

```bash
uv format --check
uv format --diff
uv format -- --line-length 100
uv format -- src/package
```

Ask before running mutating format commands in a user project. Prefer `--check` or `--diff` during review.

## `uv check`

`uv check` currently uses ty for type checking. By default, all Python files in the project are checked. Options can select extras and dependency groups, and the command shares many project/environment/index/Python flags with other uv project commands.

Use this when the user asks for uv-native project checks or type-check feedback. If the project already has its own lint/type/test commands, respect local conventions too.

## `uv audit`

`uv audit` audits dependencies for known vulnerabilities and adverse package statuses. By default, current CLI docs state all extras and groups in the project are audited; use `--no-extra`, `--no-group`, and related options to narrow scope.

Before interpreting audit output:

- note which extras/groups were included;
- note whether the lockfile was current;
- consider private indexes and credentials;
- distinguish vulnerability findings from deprecation/quarantine/adverse-status findings.

## Safety and caveats

- Formatting changes source files; ask first unless the user requested formatting.
- `--allow-insecure-host` disables TLS verification; avoid it unless explicitly approved for a trusted network.
- Audit/check commands may need dependency resolution, installed environments, indexes, or network access depending on flags and cache state.
- Do not claim a project is secure solely because `uv audit` passes; it is one dependency audit signal.

## Cross-links

- Project command behavior: `projects.md`.
- Lock and sync controls: `locking-resolution.md`.
- Indexes/auth/certificates: `indexes-auth.md`.
- Configuration and CI flags: `configuration.md`.
