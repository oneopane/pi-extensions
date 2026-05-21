# Decision log

| Date | Decision | Rationale | Status |
|---|---|---|---|
| 2026-05-20 | Use `docs/plans/prompt-context-command-export/` for this RFC package. | Requested slug did not collide; `docs/plans/` exists. | Confirmed |
| 2026-05-20 | Build on `packages/shared/src/prompt/context/` rather than replacing it. | Shared API already provides deterministic context bundle primitives, renderers, validation, manifests, and pure adapters. | Confirmed |
| 2026-05-20 | Keep `packages/shared` headless. | Required by `AGENTS.md` and `packages/shared/AGENTS.md`; command/export orchestration has Pi runtime behavior. | Confirmed |
| 2026-05-20 | Place v1 orchestration in Prompt Workbench, not shared. | Prompt Workbench owns prompt preparation, preview/export, artifacts, recipes, generated commands, and has a no-submit boundary. | Recommended |
| 2026-05-20 | Support both static and dynamic export modes. | Static Markdown provides durable editable artifacts; dynamic commands satisfy rebuildable slash-command reuse. | Confirmed |
| 2026-05-20 | Extend `/prompt:export` for new formats instead of introducing an unrelated top-level command first. | Existing user mental model and implementation already cover export of latest prompt artifacts. | Recommended |
| 2026-05-20 | Generate static Pi command files under `commands/<slug>.md`. | Root `package.json` already exposes `./commands` as Pi prompt templates; `commands/rfc-handoff.md` confirms format. | Recommended |
| 2026-05-20 | Use Prompt Workbench-generated extension commands for dynamic rebuildable exports. | Pi Markdown prompt templates are static expansion files and cannot run code to rebuild context bundles. | Recommended |
| 2026-05-20 | Default dynamic command namespace to `prompt:<slug>`. | Matches Prompt Workbench recipe commands and reduces collision risk. | Recommended |
| 2026-05-20 | Dynamic command handlers preview/insert/copy and do not auto-submit generated prompts. | Preserves Prompt Workbench preparation boundary and avoids `sendUserMessage` with generated prompts. | Recommended |
| 2026-05-20 | Treat session-derived context as static snapshot-only in v1. | Shared is headless and does not know Pi session semantics; session data can be sensitive. | Recommended |
| 2026-05-20 | Reuse shared `PromptContextSourceInput` for dynamic source recipes. | Avoids parallel source/range/budget schemas and enables shared validation/provenance. | Recommended |
| 2026-05-20 | Preserve existing `/prompt:export` JSON behavior. | Avoids breaking existing users/tests; new formats should be additive. | Confirmed |
| 2026-05-20 | Default to deterministic tests and no real-model requirements. | Required by `TESTING.md`; feature logic is mostly pure export/render/load behavior. | Confirmed |
