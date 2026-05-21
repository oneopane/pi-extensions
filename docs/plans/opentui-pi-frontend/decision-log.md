# Decision log

## Confirmed decisions from user request

### D1 — Produce design/RFC only

Decision: This session produces an implementation-ready design package only and does not implement code.

Rationale: User explicitly requested design/RFC only.

### D2 — Target an OpenTUI-based Pi frontend

Decision: The design targets a Pi frontend built with OpenTUI.

Rationale: User objective is an OpenTUI frontend close to Pi's native TUI.

### D3 — Prefer in-process Pi SDK/runtime over RPC

Decision: Full compatibility path uses Pi SDK/runtime in-process and binds a custom `ExtensionUIContext`.

Rationale: RPC mode supports only serialized/simple extension UI and degrades rich TUI APIs.

### D4 — Preserve existing Pi extension UI APIs as much as practical

Decision: The frontend should implement the existing `ExtensionUIContext` contract and support existing extension patterns.

Rationale: Primary goal is Pi-extension UI experience close to native TUI.

### D5 — Use existing Pi lifecycle/binding patterns

Decision: Bind extension UI through `session.bindExtensions({ uiContext, ... })` and rebind after session replacement.

Rationale: SDK docs and native/RPC modes use this lifecycle.

### D6 — Keep RFC content under `docs/plans/opentui-pi-frontend/`

Decision: Created the requested target directory because it did not already exist.

Rationale: User specified target output path and collision behavior.

## Inferred decisions in this RFC

### I1 — Start as standalone experimental package if location is not otherwise specified

Decision: Recommend `packages/opentui-pi-frontend/` for first implementation.

Rationale: Current repo is a Pi extensions/support monorepo; standalone package enables atomic review without upstream Pi changes. This remains open pending maintainer confirmation.

### I2 — Use OpenTUI core renderables directly for MVP

Decision: Recommend direct OpenTUI core renderables instead of React/Solid.

Rationale: Direct core renderables reduce abstraction around focus/key/rendering, which is important for Pi TUI compatibility wrappers.

### I3 — Use `alternate-screen` first

Decision: MVP should use OpenTUI `alternate-screen` shell.

Rationale: Full-screen control is better for rich dialogs, overlays, editor replacement, custom renderers, and tool expansion. `split-footer` is deferred.

### I4 — Implement compatibility in tiers

Decision: Stage support as Tier 1 simple UI, Tier 2 autocomplete/component widgets/renderers, Tier 3 custom UI/editor.

Rationale: Full arbitrary Pi TUI component compatibility is feasible but high risk. Tiering creates useful milestones.

### I5 — Build an ANSI-to-OpenTUI `StyledText` bridge

Decision: Implement a dedicated ANSI parser/bridge.

Rationale: Pi TUI components emit ANSI-styled strings; OpenTUI text content uses plain strings or `StyledText` and reviewed source did not show automatic ANSI parsing in `TextRenderable`.

### I6 — Keep OpenTUI plugin slots as future enhancement

Decision: Do not use OpenTUI plugin slots as MVP extension API.

Rationale: Existing Pi extension API compatibility is the goal. Slots can be added later for frontend-native plugins.

## Rejected alternatives

### R1 — Primary RPC implementation for full compatibility

Rejected.

Rationale:

- RPC `custom()` returns `undefined`.
- RPC custom footer/header/editor and tool expansion APIs are no-ops/degraded.
- RPC cannot serialize arbitrary `@earendil-works/pi-tui` components or callbacks.

### R2 — OpenTUI-native-only extension surface

Rejected for MVP.

Rationale:

- It would not preserve existing Pi extensions.
- It would require extension authors to rewrite UI code.

### R3 — Reusing Pi native TUI wholesale inside OpenTUI

Rejected.

Rationale:

- Two layout/focus/render loops would fight each other.
- It would reduce OpenTUI to an ANSI transport instead of a frontend framework.
- It would not provide structured OpenTUI widgets, layout, or testing benefits.

### R4 — `split-footer` as initial architecture

Deferred, not permanently rejected.

Rationale:

- Attractive for scrollback output.
- Harder for interactive timeline reflow, overlays, custom renderer focus, and editor replacement.

### R5 — Broad third-party frontend survey

Rejected for this RFC.

Rationale:

- Prior work already established the relevant compatibility split: in-process/native TUI paths support rich extension UI; RPC/web/native clients usually support only serialized/simple UI.

## Decisions pending confirmation

### P1 — Final implementation location

Pending.

Options:

- `packages/opentui-pi-frontend/` in this repo.
- Upstream Pi as new mode.
- Separate package/repo.

### P2 — MVP custom component requirement

Pending.

Options:

- Simple UI MVP only.
- Custom renderer wrapper required.
- Full `ctx.ui.custom()` and custom editor required.

### P3 — Bun-only MVP

Pending.

Recommendation: Bun-only MVP, matching OpenTUI current documented status.

### P4 — Internal Pi import policy

Pending.

Recommendation: avoid installed `dist/...` internals unless maintainers explicitly allow isolated adapter imports.
