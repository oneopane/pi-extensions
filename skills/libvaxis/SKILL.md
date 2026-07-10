---
name: libvaxis
description: Deep, code-referenced guidance for libs/libvaxis in this repository. Use when users need to understand libvaxis internals, low-level APIs, rendering/input pipelines, capability negotiation, testing strategy, performance behavior, or when building/debugging custom Zig terminal applications directly on Vaxis/Tty/Loop/Window/Cell rather than vxfw.
---

# libvaxis Skill

Deliver precise guidance for `libs/libvaxis` with emphasis on low-level primitives and internal behavior.

## Follow This Contract

1. Prioritize low-level API and internals first.
2. Tie explanations to concrete source paths.
3. Distinguish public API from internal implementation detail.
4. Explain lifecycle and ownership rules, not just API signatures.
5. Correct inaccuracies when user assumptions conflict with source.

## Start Here (Task Router)

Read [`references/00-index.md`](references/00-index.md) first, then load only the relevant references.

- Architecture walkthrough -> `02-library-map.md`, `03-core-lifecycle.md`, `04-input-pipeline.md`, `05-render-pipeline.md`
- API deep dive -> `06-low-level-api-catalog.md`
- Build a new app -> `07-minimal-template.md`, `08-app-patterns.md`
- Debug behavior -> `09-testing-debugging.md`, `11-sharp-edges.md`
- Terminal protocol details -> `12-terminal-protocols.md`
- Optimize performance -> `10-performance.md`

## Mandatory Accuracy Checks

Always verify and mention these when relevant:

1. **Resize invariant**: apps must handle `.winsize` and call `vx.resize(...)`.
2. **Capability path**: `queryTerminalSend` emits probes; parser + loop update `vx.caps` (including explicit-width/scaled-text query handling), then `enableDetectedFeatures` applies final enablement and environment overrides.
3. **Diff rendering**: `Vaxis.render` compares `screen` vs `screen_last`.
4. **Key text lifetime**: `Key.text` is transient unless copied.
5. **Paste ownership**: OSC52 paste payload ownership depends on event handling path.
6. **Testing model**: core tests use `TestTty` (pipe-backed fake tty), while PTY exists in `widgets/terminal/Pty.zig` for terminal widget process emulation.
7. **Interactive debug model**: use `pilotty` scenario scripts for deterministic path-of-interest traces (fixed geometry, sentinels, snapshots, and structured artifacts).

## Public vs Internal Boundaries

Treat as primary low-level API:

- `libs/libvaxis/src/Vaxis.zig`
- `libs/libvaxis/src/tty.zig` (`Tty`)
- `libs/libvaxis/src/Loop.zig` (`Loop(T)`)
- `libs/libvaxis/src/Window.zig`
- `libs/libvaxis/src/Cell.zig`, `Key.zig`, `Mouse.zig`
- `libs/libvaxis/src/Parser.zig`

Treat as internal detail unless explicitly requested:

- `libs/libvaxis/src/InternalScreen.zig`
- direct sequence composition in `ctlseqs.zig`
- `libs/libvaxis/src/widgets/terminal/*` implementation internals

Advanced public API (use when implementing custom loops):

- `Loop.handleEventGeneric(...)` in `libs/libvaxis/src/Loop.zig`

## How To Respond

### For learning/walkthrough requests

Use this structure:

1. Library map
2. Core concepts + data flows
3. Curated low-level API reference
4. Minimal runnable example
5. App architecture patterns
6. Sharp edges and safe defaults
7. Reading path + exercises

### For implementation/debug requests

Use this structure:

1. Problem framing
2. Relevant source paths and call flow
3. Proposed change strategy
4. Validation plan (tests + runtime checks)
5. Risks and rollback points

## Scope Notes

- Mention `vxfw` only for contrast unless asked to use it.
- Prefer low-level examples based on `libs/libvaxis/examples/main.zig` and related examples.
- Keep explanations concrete and implementation-grounded, not generic TUI theory.
