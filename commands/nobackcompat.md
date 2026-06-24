---
description: Automatically add/enforce no-backwards-compatibility policy in AGENTS.md
argument-hint: "[task/context]"
---
You must take action now. This is not just a reminder.

Automatically ensure the current working directory's agent instructions contain the no-backwards-compatibility policy for this early-stage greenhouse project.

Procedure:

1. In the current working directory, inspect only these possible files:
   - `AGENTS.md`
   - `agents.md`
2. If one exists, use it. Prefer `AGENTS.md` if both exist.
3. If neither exists, create `AGENTS.md` in the current working directory.
4. Check whether the chosen file already contains the policy. Treat it as present if it contains either:
   - `## Early-stage compatibility policy`
   - `prefer breaking changes over compatibility shims`
5. If the policy is missing, append the following section exactly once. Do not ask first.
6. If the policy is already present, do not edit the file; just remind yourself/me that this policy applies.

Append this section when missing:

```markdown
## Early-stage compatibility policy

This is an early-stage, greenhouse codebase with no external users or stability guarantees unless explicitly stated otherwise. Do not spend effort preserving backwards compatibility by default.

When changing APIs, data models, configuration, commands, file formats, or internal architecture:

- Prefer clean breaking changes over compatibility shims, migrations, aliases, deprecation paths, or legacy adapters.
- Update all in-repo call sites, tests, fixtures, and docs to the new shape immediately.
- Delete obsolete code rather than keeping old paths alive.
- Do not add fallback behavior for historical formats unless the user explicitly asks for it.
- If a compatibility-preserving approach seems safer, pause and ask before implementing it.

Default assumption: correctness, simplicity, and forward velocity matter more than backwards compatibility.
```

After completing the file check/write, respond briefly with:

- Which file was created/updated/already had the policy
- A blunt reminder: no backwards compatibility unless explicitly requested; prefer breaking changes and update the repo to match
- If arguments were supplied, apply that reminder to this context: `$ARGUMENTS`

Arguments/context from the user: $ARGUMENTS
