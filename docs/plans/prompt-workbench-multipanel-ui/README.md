# Prompt Workbench Multi-Panel UI RFC

Status: implemented in `packages/prompt-workbench` (review overlay, multi-panel prepare overlay, direct setting pickers, context presets, tests, and docs).

## Executive summary

Prompt Workbench already has the right safety model: it prepares prompt artifacts, previews them, and only inserts/copies after explicit user action. The current terminal UI is functional, but its stacked-card and menu-like overlays make users scan too much, change settings through low-affordance controls, and review artifact internals before the actual prepared prompt.

This RFC recommends a phased redesign of `packages/prompt-workbench` into a compact multi-panel terminal workbench:

1. A **Prepare** overlay with source, output settings, context, and revision notes visible at once.
2. A **Review** overlay with the final prompt as the primary panel and diagnostics/artifact metadata in a secondary inspector.
3. Cleaner parameter selection using row focus plus picker/detail panels instead of Enter-to-cycle as the only interaction.
4. Intent-first context presets with advanced knobs preserved.
5. Responsive degradation to a single-column layout and existing fallback menus when custom TUI is unavailable.

No execution behavior should change: Prompt Workbench must continue to avoid `sendUserMessage`, tool invocation, PAM handoff, or any automatic downstream execution.

## Documents

- [01-context-and-existing-system.md](./01-context-and-existing-system.md) — current system, UI flows, evidence, constraints.
- [02-proposed-architecture.md](./02-proposed-architecture.md) — proposed multi-panel UX, interaction model, alternatives, tradeoffs.
- [03-file-level-change-plan.md](./03-file-level-change-plan.md) — expected file-level changes and relevant symbols.
- [04-implementation-plan.md](./04-implementation-plan.md) — atomic implementation plan for coding agents.
- [05-testing-rollout-and-risks.md](./05-testing-rollout-and-risks.md) — validation, rollout, risks, acceptance criteria, checklist.

## High-level recommendation

Implement the redesign in three phases:

1. **Review overlay first**: final prompt first, right-side inspector/details mode, explicit Insert/Copy labels. This addresses the highest-friction review issue with limited state changes.
2. **Prepare overlay multi-panel**: replace stacked cards with panel navigation, source/settings/context/notes panels, and responsive single-column fallback.
3. **Cleaner selectors and context presets**: add reusable picker/list primitives, direct enum selection, context presets, and optional preview-integrated export/feedback.

## Key constraints

- `packages/prompt-workbench/AGENTS.md` defines a hard boundary: no `sendUserMessage`, no tools/PAM/downstream execution, target profiles are inert.
- `packages/prompt-workbench/README.md` says Prompt Workbench may render, preview, copy, insert after explicit action, export inert artifacts, and persist compact metadata only.
- Existing tests in `packages/prompt-workbench/test/preview-output.test.ts` assert prompt-only insertion and no `sendUserMessage` usage.
- Pi TUI components must return lines no wider than the provided `width`, handle invalidation, and call `tui.requestRender()` after state changes.

## Implementation notes

- The implemented prepare breakpoints are slightly narrower than the RFC sketch: wide starts around 112 columns, medium around 84 columns, and narrower views use single-panel focus. This matched the existing overlay min-width constraints while keeping lines width-safe.
- The first implementation kept the existing lightweight inline editor for source/notes/manual snippets rather than replacing it with a new focusable editor component.
- Context preset state remains derived UI state, not persisted data. Selecting `Raw notes + last assistant response` sets `contextPolicy: "custom"`, enables/creates the last-assistant source, disables session-tail when present, and preserves manual snippets.
- Preview-integrated export/feedback remains a future optional phase; existing `/prompt:export` and `/prompt:feedback` commands are unchanged.

## Non-goals

- Do not redesign model generation, structured output, artifact normalization, recipes, or export formats.
- Do not remove legacy template compatibility.
- Do not change Prompt Workbench's preparation-only safety boundary.
- Do not require Pi core changes unless code verification later proves existing TUI APIs insufficient.
