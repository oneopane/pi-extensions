# PAM Tool Call Box UI/UX Implementation Notes

Implemented from `docs/plans/pam-tool-call-box-ui-ux-plan.md`.

## Shared renderer extraction

The reusable tool-box shell now lives in `agent/extensions/improvement-kit/src/ui/toolBox` and is exported as the `toolBox` namespace. Improvement Kit owns:

- `createModeStore()` per-extension display mode state.
- `createLineBlock()` ANSI/display-width-safe line rendering.
- Generic bounded formatting and shape extraction helpers.
- Section provider/builder abstractions.
- Generic status defaults, debug diagnostics, and `createRenderers()` for Pi `renderCall`/`renderResult` hooks.

PAM keeps domain semantics in `src/ui/pamToolBoxProfiles.ts` and `src/ui/renderers.ts`: PAM tool families, durable refs, manifest/session info, next command suggestions, activity classification/filtering, audit sections, and profile-specific summaries. The public PAM exports remain stable (`pamToolRenderers`, `pamToolCallRenderer`, `pamToolResultRenderer`, display mode helpers), but the tool call/result shell delegates to `toolBox.createRenderers()`.

Minimal shared API example:

```ts
import { toolBox } from "@oneopane/improvement-kit";

const modeStore = toolBox.createModeStore({
  modes: ["normal", "compact", "expanded"],
  defaultMode: "normal",
});

const renderers = toolBox.createRenderers({
  modeStore,
  profile: {
    name: "my_tool",
    label: "My Tool",
    family: "data",
    sections: [ctx => [{ title: "Result:", lines: ["ok"] }]],
  },
});
```

## Implemented in PAM extension

- Baseline copy polish, status glyphs, family badges, bounded previews, timing, usage, budget, status health profile, and activity summaries.
- Tool-specific profiles for:
  - `pam_call_agent`
  - `pam_spawn_agent`
  - `pam_agent_status`
  - `pam_record_insight`
  - `pam_agents` / `pam_list_agents`
  - `pam_run_typed`
  - `pam_run_parallel`
- PAM-only process-local display modes:
  - `normal`
  - `compact`
  - `expanded`
  - `debug`
  - `audit`
  - `copy-friendly`
  - `answer-only`
- PAM-only process-local activity filters:
  - `none`
  - `significant`
  - `errors`
  - `tools`
  - `all-counted`
  - `forensic`

Configure future/rerendered tool boxes with:

```text
/pam ui mode <normal|compact|expanded|debug|audit|copy-friendly|answer-only>
/pam ui cycle
/pam ui activity <none|significant|errors|tools|all-counted|forensic>
```

These settings are intentionally process-local for now. They are not persisted to Pi settings and do not create per-row state. `compact` mode keeps both call and result rows one-line, even when Pi's global expansion state is enabled.

## Durable refs, audit, and width behavior

Expanded renderer sections now prefer canonical refs where PAM has stable IDs, including `manifest:<id>` and `session:<id>`, while keeping paths as secondary metadata such as `manifest path:` or `session path:`. Artifact paths are no longer treated as manifest paths.

Audit mode surfaces manifest refs/paths/hashes, prompt snapshot refs/hashes, policy IDs/hashes/decisions, replay eligibility/reasons, and session refs/paths when those fields are present in tool details.

PAM tool renderers use a width-aware text component for tool rows: wide output keeps compact padded rows; narrow output splits separator/table rows before truncation so important IDs survive better. This remains a PAM-side approximation rather than a full Pi-core table/action component.

## Tool naming clarification

`pam_agents` renders durable agent sessions and session binding status. `pam_list_agents` renders typed registry agent definitions. The original proposal examples used `pam_list_agents` for session-like output; implementation follows the actual tool semantics.

## Deferred shortcut support

No global keyboard shortcut was added for mode cycling. `/pam ui cycle` is the documented PAM command surface. A global keybinding still needs a clear Pi keybinding contract and discoverability story to avoid conflicts.

## Interactive tool-box follow-up checklist

Improvement Kit now exports roadmap hook types (`ToolBoxAction`, `ToolBoxInteractiveOptions`) but does not implement interactive tool rows yet. Candidate first features:

- [ ] Section toggles/collapsible sections.
- [ ] Action menu for extension-provided `ToolBoxAction`s.
- [ ] Copy-summary action using `copySummary`.
- [ ] Per-row focus state and keyboard routing.

## Pi-core features required for full roadmap

The following require or strongly benefit from Pi-core support rather than PAM-only rendering:

- Multiple first-class per-row display modes beyond boolean `expanded`.
- Per-tool-row expansion and persistent per-tool UI state.
- Focus/select model for tool boxes.
- Section-level folding/toggles.
- Actionable command links inside tool boxes.
- Copy current tool summary shortcut / clipboard integration.
- Open manifest/session/run refs directly from rendered rows.
- Native structured table/badge/action components for tool renderers.

PAM-side renderers now provide stable summaries and command strings that can be upgraded to first-class actions when Pi exposes the necessary APIs.
