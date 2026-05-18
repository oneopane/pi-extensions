# Merged PAM UI/UX Validation Report

## 1. Summary

Overall alignment is **partial-to-good structurally, but incomplete against the documented design/plan**.

The implementation follows the planned phase sequence and creates the main scaffolding: object refs, projections, actions, attention, replay UX, inspect/search/topology/timeline/lineage/policy surfaces, tool renderers, completions, resources, tests, and pilotty artifacts.

The main gaps are **depth, semantic completeness, and acceptance rigor**, not total absence of phases.

Highest-risk deviations:

1. Replay does not record required `replayed-from` / `rerun-of` relations.
2. Many documented object actions are missing, disabled forever, or not executable.
3. Default PAM UI still shows dashboard/telemetry noise instead of attention-first minimal state.
4. Projection relations/sections/timelines/topology/lineage are much thinner than the design requires.
5. Attention derivation misses several required operational rules and lacks stale-item retirement.
6. Type diagnostics were reported by the separate validation and should be treated as a release blocker until confirmed or waived.

---

## 2. Method

Merged from two validation passes.

Reviewed:

- `agent/extensions/pam/docs/ui-ux-design.md`
- `agent/extensions/pam/docs/ui-ux-plan.md`
- `.ralph/pam-ui-ux.md`
- `.ralph/artifacts/pam-ui-ux/phase-*`
- Jujutsu commits `dd3b0801` through `9aa40b77`
- Relevant implementation files under:
  - `agent/extensions/pam/src`
  - `agent/extensions/pam/test`
  - `agent/extensions/pam/resources`

Validation performed across both reports:

- Jujutsu history/diff inspection.
- Targeted source review of projection/action/UI/replay/rendering/resource code.
- Targeted PAM UI/UX tests:
  - One pass: `45 pass, 0 fail`
  - Separate pass: `96 pass, 0 fail`
- Pilotty artifacts reviewed/considered.
- Separate validation ran LSP diagnostics and reported unresolved Pi SDK module types plus TypeScript/JSON typing issues.

No files were modified.

---

## 3. Findings

### PAM-VAL-001

- Severity: **Major**
- Type: **Missed requirement**
- Location: `agent/extensions/pam/src/services/manifests.ts`, `replayManifestService()`
- Expected: Design §9.2 requires replay to record:
  - new manifest `replayed-from` old manifest
  - new run `rerun-of` old run
- Actual: Replay calls `InvocationRunner.run({ ...request, parentInvocationId })` but does not persist these relations.
- Impact: Replay causality is missing from lineage and audit surfaces.
- Recommended next step: Persist `replayed-from` and `rerun-of` relations after replay, including override reasons.

### PAM-VAL-002

- Severity: **Major**
- Type: **Missed requirement**
- Location: `src/services/projections.ts`, `derivePamObjectActions()`; `src/services/actions.ts`
- Expected: Design §§2.4, 4, 8 define broad state-sensitive actions for runs, tasks, invocations, manifests, agents, revisions, policies, artifacts, flow graphs, and attention items.
- Actual: Action coverage is partial. `rerun` and `diff` are disabled; many actions are absent; `executePamObjectAction()` still throws for unhandled action kinds.
- Impact: “Safe next actions explicit” is only partially delivered.
- Recommended next step: Implement or explicitly defer each documented action with tested enabled/disabled behavior.

### PAM-VAL-003

- Severity: **Major**
- Type: **Plan deviation**
- Location: `src/registerSupport.ts`, `refreshPamUi()` / `snapshotLines()`
- Expected: Design §5.4 and Plan Phase 4 require avoiding noisy dashboard telemetry unless dashboard is enabled.
- Actual: `refreshPamUi()` always sets the PAM widget, and `snapshotLines()` still includes `PAM Dashboard`, run counts, queue, active run, failures, and annotations.
- Impact: Default UI remains dashboard/noise-heavy instead of attention-first.
- Recommended next step: Suppress/minimize widget when attention is clear; move full telemetry to `/pam dashboard`.

### PAM-VAL-004

- Severity: **Major**
- Type: **Missed requirement**
- Location: `src/services/projections.ts`, `buildStateAttentionCandidates()`
- Expected: Design §5.2 requires attention rules for failed task/run, blocked policy decisions, draft revisions, invalid output, stale running, stale outbox, repeated failures/retry storms, replayable failed manifests, audit gaps.
- Actual: Some rules exist, but stale outbox, repeated failures/retry-storm, audit-gap, and gate-decision-derived policy attention are missing.
- Impact: PAM can miss important operational issues.
- Recommended next step: Add derivation rules and tests for every §5.2 row.

### PAM-VAL-005

- Severity: **Major**
- Type: **Missed requirement**
- Location: `src/services/projections.ts`, `derivedRelationsForState()` and projectors
- Expected: Design §4 requires rich object relations across manifests, revisions, policies, artifacts, agents, tasks, invocations, and runs.
- Actual: Derived relations are mostly run/task/invocation/flowGraph basics. Many documented relation families are absent. One relation models `task governed-by agent`, which appears semantically wrong.
- Impact: Inspection, lineage, topology, and actions lack the semantic graph promised by the design.
- Recommended next step: Add relation derivation coverage per object type and assert relation families in tests.

### PAM-VAL-006

- Severity: **Major**
- Type: **Missed requirement**
- Location: `src/services/projections.ts`, object projectors
- Expected: Design §4 requires rich projection sections: gates, artifacts, recent events, agent/caller/session/activity, policy limits/filesystem/decisions, failed critical path, etc.
- Actual: Most projections expose minimal raw JSON sections.
- Impact: PAM is object-addressable but not yet the intended semantic debugging surface.
- Recommended next step: Expand projection builders against the doc’s section lists and test required section names/content.

### PAM-VAL-007

- Severity: **Major**
- Type: **Missed requirement**
- Location: `src/services/projections.ts`, `lineageProjectionService()`
- Expected: Design §11.3 expects generic relation graph lineage with multi-hop replay/rerun/contains paths.
- Actual: Only immediate edges adjacent to the root are returned.
- Impact: Lineage cannot explain full provenance chains.
- Recommended next step: Add recursive traversal with cycle/depth limits.

### PAM-VAL-008

- Severity: **Major**
- Type: **Missed requirement**
- Location: `src/services/projections.ts`, `topologyProjectionService()`; `src/ui/topologyView.ts`
- Expected: Design §11.1 requires tree topology for runs, flow graphs, and invocations, including inferred topology when no graph exists.
- Actual: Flow graphs render as simple node lists; runs mostly render relation lists; invocation topology is shallow.
- Impact: Topology view is not yet the planned debugging surface.
- Recommended next step: Build explicit topology models for run, invocation, and flowGraph refs.

### PAM-VAL-009

- Severity: **Major**
- Type: **Missed requirement**
- Location: `src/services/projections.ts`, timelines
- Expected: Design §§2.3, 11.2 require normalized chronological timelines from lifecycle, event log, policies, approvals, manifests, and task/invocation transitions.
- Actual: Timeline derivation is incomplete and largely depends on limited event refs.
- Impact: Key incident sequences can be missing.
- Recommended next step: Add timeline builders per object type.

### PAM-VAL-010

- Severity: **Major**
- Type: **Plan deviation / Quality concern**
- Location: `src/core/runtime/manifest.ts`; `src/services/projections.ts`, `projectManifest()`
- Expected: Design §9.1 includes replay redaction metadata and replay eligibility without leaking raw input.
- Actual: `replayInputRef` lacks `redactionPolicy`, and manifest projections read/include raw replay input.
- Impact: Schema drift plus possible sensitive data exposure in UI/transcript.
- Recommended next step: Add redaction metadata and avoid rendering raw replay input by default.

### PAM-VAL-011

- Severity: **Major**
- Type: **Quality concern**
- Location: `agent/extensions/pam/src`
- Expected: Final implementation should be type/build clean or have documented accepted diagnostics.
- Actual: Separate validation reported unresolved Pi SDK module types and TypeScript/JSON typing errors.
- Impact: Type health may be degraded even though Bun tests pass.
- Recommended next step: Run authoritative repo typecheck/build and fix or document pre-existing diagnostics.

### PAM-VAL-012

- Severity: **Major**
- Type: **Quality concern**
- Location: `src/services/projections.ts`, `deriveAttentionItems()`
- Expected: Derived attention should reflect current operational state while preserving ack/resolve provenance.
- Actual: Stale derived attention items are not clearly removed or auto-retired when underlying conditions disappear.
- Impact: Attention can remain noisy or incorrect over time.
- Recommended next step: Define lifecycle policy for inactive dedupe keys and implement retirement/resolution.

### PAM-VAL-013

- Severity: **Minor**
- Type: **Plan deviation**
- Location: `src/ui/inspectView.ts`, `src/ui/components.ts`
- Expected: Design §6.2 requires `up/down`, `enter`, `tab`, `a`, `r`, `t`, `l`, `g`, `esc`.
- Actual: Simple menu supports basic up/down/enter/escape only.
- Impact: Inspector is usable but below designed interaction model.
- Recommended next step: Add section shortcuts and pilotty tests.

### PAM-VAL-014

- Severity: **Minor**
- Type: **Plan deviation**
- Location: `src/ui/objectShell.ts`
- Expected: Design §6.3 calls for tabs: Attention, Recent, Browse, Search, Actions, with focused object state.
- Actual: `/pam` opens a single select palette.
- Impact: Default shell exists but is less capable than planned.
- Recommended next step: Implement tabs/focus state or revise plan to define this as MVP.

### PAM-VAL-015

- Severity: **Minor**
- Type: **Missed requirement**
- Location: `src/ui/completions.ts`, `src/registerUi.ts`
- Expected: Design §13 says cache IDs on session start, registry reload, run creation, revision creation/approval.
- Actual: Cache refresh is wired to session start and some `/pam` UI command paths, but not registry/revision tool mutations.
- Impact: Completions can become stale.
- Recommended next step: Add event/service-level cache invalidation or refresh after relevant tools.

### PAM-VAL-016

- Severity: **Minor**
- Type: **Missed requirement**
- Location: `src/services/projections.ts`, `projectPolicy()`
- Expected: Design §4.7 says policy projection source includes typed registry policies and builtin policies.
- Actual: Only typed registry policies appear supported.
- Impact: Builtin policies like `read-only` may not be inspectable.
- Recommended next step: Add builtin policy projection support.

### PAM-VAL-017

- Severity: **Minor**
- Type: **Missed requirement**
- Location: `src/services/projections.ts`, `searchPamObjects()`
- Expected: Design §6.4 says search dimensions include event type, tool name, source path, structured output failure kind, artifact path, etc.; MVP can substring across projections and events.
- Actual: Search is substring over projections/sections, not event logs directly.
- Impact: Event-only or tool-name queries can be missed.
- Recommended next step: Include event-log indexing/search.

### PAM-VAL-018

- Severity: **Minor**
- Type: **Missed requirement**
- Location: `src/ui/renderers.ts`
- Expected: Design §12.3 says collapsed tool output must show status, run/task/invocation IDs, manifest ID if present, failure kind if present.
- Actual: Generic summarizer catches common top-level fields but not nested manifest refs or structured-output failure kind reliably.
- Impact: Some tool calls remain less diagnostic than planned.
- Recommended next step: Add PAM-specific extraction for manifest/failure fields.

### PAM-VAL-019

- Severity: **Minor**
- Type: **Quality concern**
- Location: `test/run-wizard.test.ts`; `.ralph/pam-ui-ux.md` Phase 9
- Expected: Plan Phase 9 acceptance includes successful typed-agent execution, invalid JSON/schema errors before execution, and result opens as projection.
- Actual: Tests cover skeleton generation and cancel-before-dispatch; pilotty cancels before live execution.
- Impact: Happy-path wizard execution and validation errors are under-tested.
- Recommended next step: Add fake/mocked dispatch tests for success and invalid input paths.

### PAM-VAL-020

- Severity: **Minor**
- Type: **Plan deviation**
- Location: `src/ui/renderers.ts`
- Expected: Design §12.1 specifically says use Pi TUI `Box + Text` for the existing status renderer.
- Actual: Renderers return custom component-shaped `textBlock()` objects.
- Impact: Likely functional, but diverges from explicit plan wording.
- Recommended next step: Either switch to `Box + Text` or update plan to allow custom component objects.

---

## 4. Missing-from-plan observations

Items the original plan should likely add or clarify:

1. **Typecheck/build gate**: tests alone are insufficient; add explicit type/build acceptance.
2. **Attention lifecycle semantics**: define how stale derived items retire.
3. **Attention thresholds**: stale outbox, retry storm, and repeated-failure thresholds need concrete values.
4. **Replay input privacy**: explicitly forbid rendering raw replay input unless user requests/authorizes it.
5. **Search ranking/staleness**: define ranking, grouping, event indexing, and cache invalidation.
6. **Palette vs full shell**: clarify whether the simple palette is acceptable MVP or whether tabbed shell is mandatory.
7. **Graph traversal limits**: lineage/topology need depth, cycle, and pagination rules.
8. **Relation/action test matrix**: require every documented relation/action family to be tested.

---

## 5. Acceptance checklist

Before considering the implementation complete:

- [ ] Replay persists `replayed-from` and `rerun-of` relations.
- [ ] Replay verifies manifest hash where possible.
- [ ] Replay input refs/snapshots include redaction metadata.
- [ ] Manifest projection does not expose raw replay input by default.
- [ ] All documented actions are implemented, explicitly deferred, or have tested disabled reasons.
- [ ] Run rerun/replay actions become enabled when replay input exists.
- [ ] Attention derivation covers every Design §5.2 rule.
- [ ] Stale derived attention items are retired/resolved/filtered.
- [ ] Default PAM widget suppresses dashboard noise unless dashboard mode is enabled.
- [ ] Projection sections match Design §4 for every object type.
- [ ] Object relations cover all documented relation families.
- [ ] Timeline includes lifecycle, manifest, policy, approval, and event-log entries.
- [ ] Lineage traverses multi-hop relation graphs safely.
- [ ] Topology renders meaningful trees for runs, invocations, and flow graphs.
- [ ] `/pam` implements the planned tabbed shell or the plan is updated to bless the simpler palette.
- [ ] Inspector keyboard shortcuts match Design §6.2.
- [ ] Builtin policies are inspectable.
- [ ] Search includes event-log dimensions.
- [ ] Completion cache refreshes after registry/revision mutations.
- [ ] Tool renderers show manifest IDs and structured-output failure kinds.
- [ ] Guided run success and invalid-input paths are tested without live side effects.
- [ ] Typecheck/build diagnostics are clean or explicitly documented as pre-existing.
- [ ] Pilotty evidence remains retained for all phase-critical interactive paths.
