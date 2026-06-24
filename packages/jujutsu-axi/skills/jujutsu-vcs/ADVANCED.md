# Advanced notes

This file is context for future `jujutsu-axi` extension development and for explaining concepts to users. It is **not** a list of workflows currently safe to execute from Pi.

## Current extension boundary

The extension currently supports safe, non-interactive, tool-mediated workflows for:

- inspecting workspace state;
- reviewing changed files and path-level session ownership;
- planning commits/splits/descriptions;
- committing explicit filesets with confirmation;
- describing or creating changes with confirmation.

The extension intentionally does not expose push, destructive restore/abandon operations, interactive commands, or broad history-editing flows in the MVP.

## Candidate future tool support

These topics may be useful future additions, but should not be presented as supported extension workflows until implemented and guarded:

- Workspace dashboards, health checks, and session workspace selection.
- Task workspace creation with dry-run/confirm path safety.
- Cross-workspace merge/linearization planning using duplicate-then-rebase to avoid stale-workspace errors.
- Phased guarded merge application: duplicate, rebase, conflict pause, finalize.
- Conflict dashboards and guarded resolution/squash support.
- Non-interactive squash workflows with explicit `--from` / `--into` semantics.
- Bookmark create/move workflows for sharing stacks.
- Sparse checkout inspection/mutation with clear safety rules.
- Review-oriented revset helpers such as `remote_bookmarks()..`.
- Hunk-level attribution instead of current path-level attribution.

## External references

Consult upstream docs before implementing future support:

- https://docs.jj-vcs.dev/latest/git-experts/
- https://docs.jj-vcs.dev/latest/github/
- https://docs.jj-vcs.dev/latest/revsets/
- https://docs.jj-vcs.dev/latest/guides/cli-revision-options/
- https://steveklabnik.github.io/jujutsu-tutorial/real-world-workflows/the-squash-workflow.html
- https://docs.jj-vcs.dev/latest/FAQ/
