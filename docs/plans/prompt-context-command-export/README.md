# Prompt context command export RFC

Status: proposed implementation-ready design. No source implementation has been performed in this RFC package.

## Executive summary

The shared prompt context bundle API now provides the headless primitives needed to build deterministic, budgeted, provenance-rich prompt evidence under `packages/shared/src/prompt/context/`. The next layer should live outside `packages/shared`: users need a workflow that takes useful prompt/context material created during work, preserves it as a durable Markdown artifact, and optionally exports it as a reusable Pi slash command.

Recommendation: implement this workflow in `packages/prompt-workbench` because Prompt Workbench already owns prompt preparation, preview, artifact export, generated recipe commands, and inert handoff envelopes. The feature should reuse `@oneopane/shared/prompt/context` for bundle resolution, rendering, manifests, hashes, and Pi-shaped adapter data. It must not add command registration or Pi runtime behavior to `packages/shared`.

The design supports two complementary export modes:

1. **Static export** — write a standalone Markdown prompt artifact under `docs/prompts/<slug>.md` and/or a Pi prompt-template file under `commands/<slug>.md` containing the exact rendered prompt/context snapshot.
2. **Dynamic command export** — write a data-only command export spec containing prompt text plus `PromptContextSourceInput` source recipes so a generated Prompt Workbench slash command can rebuild the context bundle from current files later.

## High-level recommendation

- Keep `packages/shared/src/prompt/context/` unchanged unless implementation discovers a narrow missing primitive.
- Add Prompt Workbench export orchestration around the existing latest `WorkbenchState`, `PromptArtifact`, and context source concepts.
- Extend `/prompt:export` rather than creating an unrelated extension, while keeping all downstream execution explicit and user-controlled.
- Generate plain Pi prompt templates for direct reusable commands when the user chooses static command export.
- Generate Prompt Workbench-managed dynamic commands for rebuildable context, with preview/insert/copy behavior and no automatic `sendUserMessage`.

## Navigation

1. [Context and existing system](./01-context-and-existing-system.md)
2. [Proposed architecture](./02-proposed-architecture.md)
3. [File-level change plan](./03-file-level-change-plan.md)
4. [Implementation plan](./04-implementation-plan.md)
5. [Testing, rollout, and risks](./05-testing-rollout-and-risks.md)
6. [Evidence](./evidence.md)
7. [Open questions](./open-questions.md)
8. [Decision log](./decision-log.md)

## Acceptance criteria summary

- Static Markdown export writes a human-editable artifact with prompt text, rendered context evidence, manifest/hash metadata, and privacy warnings.
- Static Pi command export writes a valid Markdown prompt template in `commands/` using Pi frontmatter and `$ARGUMENTS` safely.
- Dynamic export persists data-only source specs and registers generated Prompt Workbench commands that rebuild shared context bundles from current files.
- Shared remains headless: no command registration, no Pi session mutation, no filesystem assumptions beyond injected services.
- Prompt Workbench remains a preparation surface: previews, inserts, copies, exports, and persists inert metadata, but does not auto-submit generated prompts.
- Tests are deterministic and avoid real LLM/provider requirements by default.

## Repository/output location facts

- Repository root determined from the current working directory with `jj root`: `/Users/oneopane/.jjworkspaces/pi-extensions/context-bundler`.
- `docs/plans/` exists.
- `docs/plans/prompt-context-command-export/` did not exist before this RFC package was created, so no collision-safe suffix was needed.
