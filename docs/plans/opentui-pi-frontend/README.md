# RFC: OpenTUI Pi frontend

Status: **implementation-ready design / no code changes in this session**  
Slug: `opentui-pi-frontend`  
Directory: `docs/plans/opentui-pi-frontend/`

## Executive summary

Build the OpenTUI frontend as an in-process Pi SDK host, not as an RPC client. The frontend should create and own an `AgentSessionRuntime`, render Pi session events with OpenTUI, and bind a real `ExtensionUIContext` to each active `AgentSession` via `session.bindExtensions({ uiContext, commandContextActions, ... })`.

This keeps Pi extension behavior close to native interactive mode: dialogs, notifications, statuses, widgets, terminal title, editor text APIs, autocomplete provider composition, tool/message renderers, and custom UI can run in the same process. RPC mode remains useful as a comparison and fallback target for simple serialized UI, but it is not sufficient for rich Pi TUI component compatibility because RPC no-ops or degrades TUI-specific APIs.

High-level recommendation:

1. Start with a standalone experimental package, preferably `packages/opentui-pi-frontend`, unless maintainers decide to upstream it directly into Pi.
2. Use OpenTUI core renderables directly for the first implementation. Avoid React/Solid until core renderables prove insufficient.
3. Use `alternate-screen` as the initial fidelity-first shell mode. Treat `split-footer` as an optional later mode for scrollback-first workflows.
4. Implement Pi extension UI compatibility in staged tiers:
   - **Tier 1:** dialogs, notify, status, title, string widgets, editor text, basic theme access.
   - **Tier 2:** autocomplete provider composition, component widgets/footer/header, tool/message renderer wrapping.
   - **Tier 3:** `ctx.ui.custom()` and `setEditorComponent()` compatibility through a Pi-TUI-component wrapper.
5. Build an ANSI-to-OpenTUI `StyledText` bridge early, because Pi TUI components and themes produce ANSI-styled strings while OpenTUI `TextRenderable` expects plain strings or `StyledText`.

## Repository/root checks

- Current working directory was `/Users/oneopane/Documents/code/pi-extensions/packages/pam`.
- Repository root was verified as `/Users/oneopane/Documents/code/pi-extensions`.
- `docs/plans/` exists.
- `docs/plans/opentui-pi-frontend/` did not exist before this RFC package and was created for this design.
- All generated RFC files are contained under `docs/plans/opentui-pi-frontend/`.
- `/tmp/opentui` exists and was used for OpenTUI documentation/source evidence.

## Document map

- [`01-context-and-existing-system.md`](./01-context-and-existing-system.md) — current Pi SDK/TUI/extension architecture, relevant OpenTUI architecture, constraints, and evidence.
- [`02-proposed-architecture.md`](./02-proposed-architecture.md) — proposed OpenTUI frontend design, diagrams, adapter design, alternatives, and tradeoffs.
- [`03-file-level-change-plan.md`](./03-file-level-change-plan.md) — relevant file inventory and expected implementation changes/options.
- [`04-implementation-plan.md`](./04-implementation-plan.md) — atomic implementation steps suitable for autonomous coding agents.
- [`05-testing-rollout-and-risks.md`](./05-testing-rollout-and-risks.md) — test strategy, rollout, migration, observability, rollback, and risks.
- [`evidence.md`](./evidence.md) — concise evidence excerpts with exact file paths and symbols.
- [`open-questions.md`](./open-questions.md) — blocking and non-blocking unresolved questions.
- [`decision-log.md`](./decision-log.md) — confirmed decisions, inferred decisions, rejected alternatives, and rationale.

## Acceptance criteria summary

A completed implementation should satisfy:

- The frontend starts Pi through the SDK/runtime in-process.
- The frontend binds an OpenTUI-backed `ExtensionUIContext` on initial session startup and after every session replacement/reload.
- Dialog methods `select`, `confirm`, `input`, and `editor` behave like interactive mode and honor `AbortSignal`/timeout semantics where applicable.
- Fire-and-forget methods `notify`, `setStatus`, `setWidget`, `setTitle`, `setEditorText`, `pasteToEditor`, working-loader methods, and tool expansion state update visible OpenTUI UI.
- Existing simple extensions using only dialogs/status/string widgets work without code changes.
- Existing custom tool/message renderers returning `@earendil-works/pi-tui` `Component`s can be displayed through a compatibility wrapper or gracefully fallback with a visible warning.
- `ctx.ui.custom()` is either supported through the wrapper or explicitly gated behind a documented compatibility flag before GA.
- Tests cover extension UI method mapping, session replacement rebinding, ANSI style conversion, key forwarding, and representative extension workflows with deterministic model/session setup.

## Implementation agent checklist

Before implementation, an agent should:

- Read this full RFC package.
- Re-read Pi SDK/extension/TUI/RPC docs if Pi package versions changed.
- Re-read OpenTUI renderer/renderable/input/textarea/select/scrollbox/markdown/diff/testing docs if `/tmp/opentui` changed.
- Confirm the target implementation location with maintainers.
- Implement in atomic steps from [`04-implementation-plan.md`](./04-implementation-plan.md), running narrow deterministic tests after each step.
