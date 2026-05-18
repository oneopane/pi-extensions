
# 14. Implementation plan

## Validation standard for every phase

Each phase requires both automated validation and manual TUI verification with the `pilotty` CLI. Unit tests remain required, but a phase is not accepted until a focused pilotty scenario exercises the relevant Pi/PAM interactive path and captures reproducible evidence.

Manual verification rules:

1. Run `pilotty --help` if command syntax is uncertain; use documented commands such as `spawn`, `resize`, `wait-for`, `snapshot`, `type`, `key`, and `kill`.
2. Always set terminal size explicitly with `pilotty resize`.
3. Prefer keyboard input over mouse clicks.
4. Use `pilotty wait-for` between major steps to avoid race conditions.
5. Capture at least one text snapshot before and after the phase-specific interaction.
6. Save or record the pilotty command transcript and snapshot output in the phase notes/test log.
7. Keep each scenario focused on that phase's path of interest.

Baseline pattern:

```bash
pilotty spawn --cwd ~/.pi --name pam-phase-N pi
pilotty resize -s pam-phase-N 120 40
pilotty wait-for -s pam-phase-N ">" -t 10000
pilotty snapshot -s pam-phase-N --format text
pilotty type -s pam-phase-N "/pam status"
pilotty key -s pam-phase-N Enter
pilotty wait-for -s pam-phase-N "PAM" -t 10000
pilotty snapshot -s pam-phase-N --format text
pilotty kill -s pam-phase-N
```

Adapt the command, sentinel text, and key flow per phase. For non-UI/internal phases, use pilotty for a smoke check that Pi still starts with the PAM extension loaded and that existing `/pam` commands or renderers remain usable.

---

## Phase 0 — Extension runtime correctness

Modify:

```text
src/registerSupport.ts
index.ts
src/registerUi.ts
```

Tasks:

1. Replace fresh-per-call `new MeshStore(...)` helpers with a singleton-backed `getPamStore()` / `store` export for the extension runtime.
2. Avoid Bun-only APIs in extension runtime paths; use Node APIs where Pi loads extensions through Node/jiti.
3. Fix the existing `pam-status-snapshot` message renderer to return documented Pi TUI component-compatible objects, not raw strings. Built-in `Box + Text` is preferred when importable; local component-shaped renderers are accepted if they implement the documented component contract.

Tests:

```text
test/store.test.ts
test/public-surface.test.ts
```

Acceptance:

- Phase-specific pilotty manual verification has been run and recorded.
- In-process PAM writes share one `MeshStore.update()` queue.
- Extension runtime code does not depend on `Bun.file()`.
- Existing message renderer returns a documented component-shaped object and never a raw string.

---

## Phase 1 — Object refs and projection types

Add:

```text
src/core/objects/types.ts
src/core/objects/ref.ts
```

Tasks:

1. Define `PamObjectRef`, `PamRelationEdge`, `TimelineEvent`, `PamObjectAction`, `PamObjectProjection`.
2. Implement `parsePamObjectRef()`.
3. Implement `formatPamObjectRef()`.
4. Export from a new barrel:

```text
src/core/objects/index.ts
```

Tests:

```text
test/object-ref.test.ts
```

Acceptance:

- Phase-specific pilotty manual verification has been run and recorded.
- All supported ref strings parse.
- Formatting round-trips.
- Invalid refs return undefined.

---

## Phase 2 — State additions and relation repo

Modify:

```text
src/core/types/runtime.ts
src/store.ts
src/core/storage/runtimeRepo.ts
```

Tasks:

1. Add optional `relations` and `attentionItems` to `MeshState`.
2. Include global acknowledgement/resolution provenance fields on attention records.
3. Initialize new fields in `emptyState()`.
4. Ensure `load()` repairs missing fields.
5. Add `recordRelation()`.
6. Add `listRelations()`.

Tests:

```text
test/store.test.ts
test/relation.test.ts
```

Acceptance:

- Phase-specific pilotty manual verification has been run and recorded.
- Existing state files load.
- Relations persist.
- Relation listing works by source/target ref.
- Attention acknowledgement/resolution provenance can be persisted without duplicating all derived attention state.

---

## Phase 3 — Projection services

Add:

```text
src/services/projections.ts
src/services/actions.ts
```

Modify:

```text
src/services/index.ts
src/services.ts
```

Tasks:

1. Implement `inspectPamObject()`.
2. Implement projection builders for:
   - run
   - task
   - invocation
   - manifest
   - agent
   - revision
   - policy
   - artifact
   - flowGraph
   - attentionItem
3. Implement `derivePamObjectActions()`.
4. Derive safe `open-session` actions for invocations with `AgentSessionRef.interactable === true` and `sessionPath` present; defer true switch/fork actions.
5. Implement `timelineProjectionService()`.
6. Implement `lineageProjectionService()` using persisted + derived relations.
7. Implement `searchPamObjects()`.

Tests:

```text
test/projections.test.ts
test/actions.test.ts
```

Acceptance:

- Phase-specific pilotty manual verification has been run and recorded.
- Every object type can be inspected from seeded state.
- Failed runs derive error severity.
- Draft revisions derive approval action.
- Invocations with manifests derive open-manifest action.
- Invocations with interactable session refs derive safe open-session action.
- Old manifests without replay input disable replay with reason.

---

## Phase 4 — Attention projection

Modify/add:

```text
src/services/projections.ts
src/registerSupport.ts
```

Tasks:

1. Implement attention derivation rules.
2. Add stable attention IDs via dedupe key.
3. Persist global acknowledge/resolve status plus operator/session provenance.
4. Add acknowledge/resolve action support.
5. Change `refreshPamUi()` to attention-first:
   - show highest severity in footer
   - widget only if attention exists or dashboard enabled

Tests:

```text
test/attention.test.ts
```

Acceptance:

- Phase-specific pilotty manual verification has been run and recorded.
- Failed run creates attention item.
- Policy block creates critical/error item.
- Draft revision creates approval-required item.
- Acknowledged/resolved status survives reload with session provenance.
- No noisy dashboard when no attention.

---

## Phase 5 — Universal inspect UI

Add:

```text
src/ui/components.ts
src/ui/inspectView.ts
src/ui/objectShell.ts
src/ui/actionRunner.ts
src/ui/renderers.ts
```

Modify:

```text
src/registerUi.ts
```

Tasks:

1. Add `/pam inspect <ref>` as a subcommand of the existing `registerCommand("pam")` namespace.
2. Render `PamObjectProjection` in a modal inspector when `ctx.hasUI` is true.
3. Emit a compact `pam-object-projection` transcript message after inspection/action completion by default.
4. Fall back to transcript/custom-message output only in non-interactive/no-UI modes.
5. Support relation navigation.
6. Support action execution through `ui/actionRunner.ts` so confirmations use Pi UI context.
7. Add `/pam` default modal command palette showing attention. The validation-pass MVP is a single attention-first palette plus canonical `/pam browse`, `/pam search`, and inspector action sections rather than visible in-modal tabs.

Use Pi APIs:

- `ctx.ui.custom()`
- `SelectList`
- `Text`
- `Container`
- `Markdown`
- `DynamicBorder`

Acceptance:

- Phase-specific pilotty manual verification has been run and recorded.
- `/pam` opens an attention/object command palette, not only usage text; visible tabs are deferred because the accepted MVP maps tab concepts to palette ordering and canonical subcommands.
- `/pam inspect run:<id>` opens object detail in interactive mode and emits a compact transcript message.
- `/pam inspect run:<id>` emits message-only output when `ctx.hasUI` is false.
- Relation selection navigates to related object.
- Disabled actions show reason.
- Risky actions are confirmed in the UI layer before service execution.

---

## Phase 6 — Manifest first-class UX

Add:

```text
src/ui/manifestView.ts
```

Modify:

```text
src/core/runtime/manifest.ts
src/core/types/runtime.ts
src/services/projections.ts
src/registerUi.ts
```

Tasks:

1. Add `replayInputRef` to new manifests.
2. Persist replay input snapshots for new invocations.
3. Add `/pam manifest <id>`.
4. Add `/pam replay <manifest>`.
5. Add manifest projection sections:
   - prompts
   - policy
   - tools
   - model
   - replay eligibility

Tests:

```text
test/manifest-projection.test.ts
test/replay-input.test.ts
```

Acceptance:

- Phase-specific pilotty manual verification has been run and recorded.
- New manifest includes replay input ref.
- Old manifest replay action disabled.
- Manifest inspection displays policy/tool/model/prompt refs.

---

## Phase 7 — Topology, timeline, lineage UI

Add:

```text
src/ui/topologyView.ts
src/ui/timelineView.ts
src/ui/lineageView.ts
```

Modify:

```text
src/registerUi.ts
src/services/projections.ts
```

Tasks:

1. Add `/pam topology <ref>`.
2. Add `/pam timeline <ref>`.
3. Add `/pam lineage <ref>`.
4. Render flow graphs as trees.
5. Highlight failed/blocked nodes.
6. Let user inspect selected node.

Tests:

```text
test/topology-projection.test.ts
test/timeline-projection.test.ts
test/lineage-projection.test.ts
```

Acceptance:

- Phase-specific pilotty manual verification has been run and recorded.
- Composite run displays child topology.
- Timeline is chronological.
- Persisted rerun/replay relations appear in lineage.

---

## Phase 8 — Policy explanation

Add:

```text
src/services/policyTrace.ts
src/ui/policyTraceView.ts
```

Modify:

```text
src/registerUi.ts
src/services/index.ts
```

Tasks:

1. Implement policy trace projection.
2. Add `/pam explain-policy <ref>`.
3. Show:
   - declared policy
   - enforced tools
   - runtime guards
   - matched gate decisions
   - manifest policy snapshot

Tests:

```text
test/policy-trace.test.ts
```

Acceptance:

- Phase-specific pilotty manual verification has been run and recorded.
- Invocation policy explanation shows why allowed/blocked.
- Run explanation aggregates child policy decisions.
- Policy object shows recent usage.

---

## Phase 9 — Guided run wizard

Add:

```text
src/ui/runWizard.ts
```

Modify:

```text
src/registerUi.ts
src/services/projections.ts
```

Tasks:

1. Add `/pam run [agent]`.
2. Select agent if missing.
3. Generate JSON skeleton from input schema.
4. Open editor for input.
5. Optional settings:
   - policy
   - model
   - timeout
   - mode
6. Execute via existing `createFlow()` / `pam_run_typed` service path.
7. Show resulting run projection.

Acceptance:

- Phase-specific pilotty manual verification has been run and recorded.
- User can run typed agent without writing tool JSON manually.
- Invalid JSON/schema errors are shown before execution.
- Result opens as object projection.

---

## Phase 10 — Search and completions

Add:

```text
src/ui/objectList.ts
src/ui/completions.ts
```

Modify:

```text
src/registerUi.ts
```

Tasks:

1. Add `/pam search [query]`.
2. Add `/pam browse [type]`.
3. Add cached synchronous `getArgumentCompletions` for `/pam` subcommands, refs, and agent IDs.
4. Add `ctx.ui.addAutocompleteProvider()` only if richer editor-level async completion is needed.
5. Cache objects on session start and after registry/run changes.

Acceptance:

- Phase-specific pilotty manual verification has been run and recorded.
- `/pam inspect r<Tab>` suggests runs.
- `/pam run <Tab>` suggests agents.
- `/pam search output_invalid` finds failed invocations/manifests.

---

## Phase 11 — Tool renderers and message polish

Add:

```text
src/ui/renderers.ts
```

Modify:

```text
src/registerCoreTools.ts
src/registerOpsTools.ts
src/registerGovernanceTools.ts
src/registerUi.ts
```

Tasks:

1. Add reusable projection renderer.
2. Add tool renderers for core PAM tools.
3. Fix existing message renderer return type.
4. Use compact collapsed summaries.
5. Use expanded details for JSON/Markdown.

Acceptance:

- Phase-specific pilotty manual verification has been run and recorded.
- PAM tool calls are readable in normal Pi transcript.
- Expanded view shows full details.
- Renderer never returns raw string.

---

## Phase 12 — PAM skills and prompt templates

Add:

```text
resources/skills/pam-orchestration/SKILL.md
resources/prompts/pam-run.md
resources/prompts/pam-debug.md
resources/prompts/pam-design-agent.md
```

Modify:

```text
index.ts
```

Tasks:

1. Add `resources_discover` handler returning PAM skill and prompt resource paths.
2. Write `pam-orchestration` skill guidance for safe typed-agent operation, registry reloads, manifests, policies, draft revisions, and durable feedback.
3. Add prompt templates for common run/debug/design-agent flows.

Acceptance:

- Phase-specific pilotty manual verification has been run and recorded.
- `/skill:pam-orchestration` is discoverable after reload.
- PAM prompt templates appear in slash-command autocomplete.
- Resource guidance does not bloat the default system prompt beyond Pi's normal skill/prompt discovery metadata.

---

# 15. Final command map

Canonical user-facing forms. Implement them as subcommands of one `registerCommand("pam", ...)` handler unless a single-token `pam:*` shortcut already exists or is explicitly needed.

```text
/pam
/pam browse [type]
/pam inspect <ref>
/pam attention
/pam search [query]
/pam run [agent]
/pam monitor [run]
/pam topology <ref>
/pam timeline <ref>
/pam lineage <ref>
/pam manifest <id>
/pam replay <manifest>
/pam diff <refA> <refB>
/pam explain-policy <ref>
```

Compatibility retained:

```text
/pam status
/pam queue
/pam dashboard
/pam audit ...
/pam annotate ...
/pam improve ...
/pam protocol ...
/pam session-find ...
/pam think ...
/pam:specific-shortcuts
```

---

# 16. Final acceptance criteria

The redesign is complete when:

1. `PamObjectRef` is the canonical way to address PAM objects.
2. Every core PAM object type has a projection.
3. Every projection has relations, timeline, and actions.
4. `/pam` defaults to an attention/object command palette, not usage text.
5. `/pam inspect <ref>` works for all object types, opening modal + transcript output interactively and message-only without UI.
6. Attention replaces noisy persistent telemetry.
7. Manifests are inspectable as first-class execution witnesses.
8. Topology, timeline, and lineage views exist.
9. Policy explanation exists.
10. Actions are state-sensitive and risk-aware.
11. Draft revision approval is exposed as an object action.
12. Safe session-path/open actions exist for invocations with interactable session refs; true switch/fork remains deferred until entry IDs are modeled.
13. Replay is enabled for new replayable manifests and disabled with explanation for old manifests.
14. Existing public tools and SDK exports remain stable.
15. All new UI uses documented Pi extension/TUI APIs.
16. `MeshStore` is singleton-backed within the extension runtime.
17. PAM orchestration skill and prompt templates are exposed through `resources_discover`.
18. Tests cover refs, projections, relations, actions, attention, manifests, topology, timeline, lineage, policy trace, renderers, and store singleton behavior.
19. Each phase has recorded pilotty manual verification evidence, including explicit terminal size, sentinel waits, and before/after snapshots.

---

# 17. MVP implementation notes and explicit deferrals

Validation remediation completed the canonical command map for `/pam attention`, `/pam monitor [run]`, and `/pam diff <refA> <refB>`. `/pam monitor` is object-centric and opens a run/invocation projection; it does not claim true background execution.

Quiet widget behavior is intentionally stricter than the earlier minimal quiet-widget wording: when there is no critical/warn/error attention, active long-running work, or pending approval, the persistent PAM widget is cleared. `/pam dashboard` remains the explicit full telemetry surface.

Replay snapshots now record replay mode, original request identity, typed input when present, composite input when present, agent/revision, policy/model/context/artifact/redaction metadata, and rendered prompt text. Rendered-prompt and typed-input replay use the existing invocation runner path. Composite input replay is captured and disabled with an explicit reason until replay can safely resolve and rehydrate the composite definition at the recorded revision.

Prompt snapshot relations remain represented through manifest `rendered-from` revision edges and manifest prompt snapshot sections. A separate `promptSnapshot` PAM object type is deferred until prompt snapshots are promoted to durable addressable objects.
