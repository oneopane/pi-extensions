# Improvement Kit / PAM cleanup inventory

Date: 2026-05-17

## Summary

`agent/extensions/improvement-kit` now owns the reusable feedback, evidence/session-search, forms, candidate/proposal, storage, generic command, and generic tool functionality that was previously mixed into `agent/extensions/pam`.

PAM keeps PAM runtime/orchestration concerns and compatibility wrappers. Generic session search has been reduced to a PAM shim over Improvement Kit, generic feedback/protocol records are Improvement Kit-backed, and generic learning lifecycle operations delegate to Improvement Kit. The final breaking migration has been completed: PAM MeshStore no longer stores annotation or learning mirrors, and Improvement Kit is the sole source for PAM feedback annotations, learning candidates, and learning proposals.

Resolved: the SDK/installer conflict has been split. `getImprovementKit(pi)` is now a side-effect-free SDK/runtime accessor, while `installImprovementKit(pi)` is the only path that registers generic Improvement Kit side effects (`feedback_record`, `/fb`, `/form`, and auto-discovery hooks). PAM registers only the `pam` domain through its adapter and can compose with the standalone Improvement Kit extension without duplicate generic surfaces.

## Functionality now provided by `agent/extensions/improvement-kit`

### SDK / extension shell

- `index.ts` — extension entrypoint; exports SDK helpers and default installer.
- `src/sdk.ts` — public side-effect-free SDK entrypoint: `getImprovementKit`; re-exports installer helpers.
- `src/runtime.ts` — singleton runtime construction shared by SDK and installer.
- `src/install.ts` — registers generic commands/tools and hooks auto-discovery exactly once.
- `src/api.ts` — public API interfaces.
- `src/types.ts` — generic feedback, evidence, candidate, proposal, domain, and store types.
- `src/constants.ts` — version, singleton key, default paths/domain.

### Storage

- `src/storage/ids.ts` — timestamps and IDs.
- `src/storage/paths.ts` — global/project/env store path resolution.
- `src/storage/events.ts` — JSONL append/read and event construction.
- `src/storage/jsonBackend.ts` — JSONL replay and `state.json` projection.
- `src/storage/store.ts` — queued store facade.
- `src/storage/importPam.ts` — PAM legacy importer for old JSONL/MeshStore records.

### Domains

- `src/domains/registry.ts` — explicit domain registry and merge behavior.
- `src/domains/autodiscovery.ts` — placeholder domains from extension command/tool source metadata.

### Feedback

- `src/feedback/records.ts` — `FeedbackRecord` construction/defaulting/validation.
- `src/feedback/service.ts` — record/list/get/update/resolve service and domain hooks.
- `src/feedback/think.ts` — generic Improvement Kit thinking prompt.

### Evidence / session search

- `src/evidence/evidenceRefs.ts` — string/structured evidence refs, dedupe, linking.
- `src/evidence/sessionSearch.ts` — bounded/redacted Pi session search and excerpts.

### Forms

- `src/forms/schemaForm.ts` — schema skeleton, fallback detection, JSON parsing.
- `src/forms/validation.ts` — lightweight JSON-schema validation.
- `src/forms/collect.ts` — JSON-editor collection and structured `FormResult`.
- `src/forms/types.ts` — form/wizard/result types.
- `src/forms/wizard.ts` — sequential schema wizard.
- `src/forms/widgets.ts` — generated-form placeholder/capability messages.

### Improvements / learning lifecycle

- `src/improvements/candidates.ts` — generic candidate creation/merge/dedupe.
- `src/improvements/proposals.ts` — approval-gated proposal state machine.
- `src/improvements/service.ts` — candidate/proposal service and action-runner integration.
- `src/improvements/actionRunners.ts` — action-runner registry; no auto-execution.

### Generic commands/tools/UI helpers

- `src/tools/feedbackRecordTool.ts` — generic `feedback_record` model-facing tool.
- `src/tools/renderers.ts` — tool summary rendering helper.
- `src/commands/args.ts` — command parsing utilities.
- `src/commands/completions.ts` — `/fb` completions.
- `src/commands/feedbackCommands.ts` — `/fb` domain/feedback/session/think/import/proposal routing.
- `src/commands/formCommands.ts` — `/form skeleton|collect|validate`.
- `src/commands/proposalCommands.ts` — `/fb candidates` and `/fb proposals` lifecycle commands.
- `src/ui/notify.ts` — command notification/send-message helpers.
- `src/ui/proposalView.ts` — candidate/proposal line formatters.
- `src/ui/schemaFormView.ts` — form output formatters.

### Tests now owned by Improvement Kit

- Storage/domains/auto-discovery: `test/storage.test.ts`, `test/domain-registry.test.ts`, `test/autodiscovery.test.ts`
- Feedback/evidence/session search: `test/feedback-service.test.ts`, `test/evidence.test.ts`, `test/session-search.test.ts`
- Forms: `test/schema-form.test.ts`, `test/wizard.test.ts`, `test/form-commands.test.ts`
- Improvements: `test/candidates.test.ts`, `test/proposals.test.ts`, `test/action-runners.test.ts`, `test/proposal-commands.test.ts`
- Commands/tool/PAM import/compat: `test/commands-args.test.ts`, `test/feedback-commands.test.ts`, `test/feedback-tool.test.ts`, `test/pam-import.test.ts`, `test/integration-pam-domain.test.ts`, `test/integration-pam-compat.test.ts`

## PAM files that should import/use Improvement Kit

### High priority: source of conflicts/duplication

| PAM file | Recommended update |
|---|---|
| `agent/extensions/pam/src/integrations/improvementKit.ts` | **Resolved.** Uses side-effect-free `getImprovementKit(pi)` and registers only the `pam` domain. |
| `agent/extensions/pam/index.ts` | **Resolved.** Keeps `registerPamImprovementKitDomain(pi)` without implicitly installing generic Improvement Kit tools/commands. |
| `agent/extensions/pam/src/registerOpsTools.ts` | **Resolved.** Session search/excerpt wrappers use Improvement Kit's generic implementation while preserving PAM tool names. |
| `agent/extensions/pam/src/sdkDispatch.ts` | **Resolved.** SDK dispatch session-search use is delegated to Improvement Kit. |
| `agent/extensions/pam/src/session-search.ts` | **Reduced.** Kept as a compatibility re-export/delegation shim rather than a duplicate implementation. |

### Feedback / annotation / protocol wrappers

| PAM file | Recommended update |
|---|---|
| `agent/extensions/pam/src/services/improvement.ts` | Keep only as compatibility wrapper for old `/pam improve` and `/pam protocol` shapes. Remove direct legacy JSONL behavior unless `PAM_FEEDBACK_LEGACY_MIRROR=1` remains required. Delegate all records to `kit.feedback.record/list`. |
| `agent/extensions/pam/src/registerUi.ts` | Keep PAM namespace parsing, but delegate feedback branches to `kit.feedback`, `kit.evidence`, and compatibility services. Avoid directly creating generic records in multiple places if service wrappers can centralize it. |
| `agent/extensions/pam/src/registerGovernanceTools.ts` | Keep `pam_record_insight` only as a compatibility wrapper around `kit.feedback.record(domain: "pam")`; do not create MeshStore annotations. If compatibility can be broken, delete this tool and use `feedback_record`. |
| `agent/extensions/pam/src/services/artifacts.ts` | **Resolved.** `annotateService()` records Improvement Kit `domain=pam`, `kind/category=annotation` feedback and no longer writes MeshStore annotations. Artifact link/excerpt services remain PAM-owned. |
| `agent/extensions/pam/src/cli.ts` | Keep old CLI commands as compatibility wrappers, but route `improve`, `protocol`, and `session find` through Improvement Kit-backed services. |
| `agent/extensions/pam/src/ui/commandMetadata.ts` | Already updated conceptually; keep metadata as compatibility aliases. |
| `agent/extensions/pam/src/ui/completions.ts` | Already updated conceptually; keep suggestions as compatibility aliases. |
| `agent/extensions/pam/README.md` and `agent/extensions/pam/docs/pam-user-manual.md` | Already describe Improvement Kit backing; update again if deleting `pam_*` wrappers. |

### Forms

| PAM file | Recommended update |
|---|---|
| `agent/extensions/pam/src/ui/schemaForm.ts` | Already a wrapper around Improvement Kit. Keep as compatibility shim or update callers to import directly from Improvement Kit. |
| `agent/extensions/pam/src/ui/runWizard.ts` | Can keep importing PAM shim, or import `collectSchemaInput/jsonSkeletonFromSchema` directly from Improvement Kit. |
| `agent/extensions/pam/src/ui/programWizard.ts` | Same as above. |
| `agent/extensions/pam/src/ui/actionRunnerModal.ts` | Same as above. |
| `agent/extensions/pam/test/schema-form.test.ts` | Either keep as a small wrapper contract test or delete because full behavior is tested in Improvement Kit. |

### Learning / proposals

| PAM file | Recommended update |
|---|---|
| `agent/extensions/pam/src/learning.ts` | **Resolved.** Keeps PAM-specific audit-finding extraction and optional proposal artifact export; Improvement Kit owns candidate/proposal lifecycle and storage. |
| `agent/extensions/pam/src/services/learning.ts` | **Resolved.** Thin compatibility service delegates list/create/transition/supersede to Improvement Kit-backed helpers. |
| `agent/extensions/pam/src/core/storage/governanceRepo.ts` | **Resolved.** Removed `upsertLearningCandidate()`, `recordLearningProposal()`, `listLearningCandidates()`, and `createAnnotation()`. Inquiry and gate decision behavior remains. |
| `agent/extensions/pam/src/core/types/governance.ts` | **Resolved.** Removed `AnnotationRecord`, `LearningCandidate`, and `LearningProposal`; kept `InquiryRecord` and `WorkflowGateDecision`. |
| `agent/extensions/pam/src/core/types/runtime.ts` | **Resolved.** Removed `annotations`, `learningCandidates`, and `learningProposals` from `MeshState`. |
| `agent/extensions/pam/src/core/storage/jsonBackend.ts` | **Resolved.** Removed initialization/repair and strips those legacy fields when old state is loaded. |
| `agent/extensions/pam/src/core/storage/sqliteBackend.ts` | **Resolved.** Removed normalization for those fields and strips them when old snapshots are loaded. |
| `agent/extensions/pam/src/core/storage/eventLog.ts` | **Resolved.** Removed projection for `annotation.created`, `learning.candidate.upserted`, and `learning.proposal.*`. |
| `agent/extensions/pam/src/reports.ts` | **Resolved.** Operational report learning summary reads Improvement Kit candidates/proposals. |
| `agent/extensions/pam/src/audit.ts` | **Resolved.** Audit generation no longer embeds MeshStore annotations; audit-generated learning hints remain artifact-local inputs for Improvement Kit candidate extraction. |
| `agent/extensions/pam/src/selftest.ts` | **Resolved.** Selftest no longer asserts MeshStore annotation/learning replay and instead uses Improvement Kit-backed service results. |

### Tests to update/delete after cleanup

| Test file | Recommended update |
|---|---|
| `agent/extensions/pam/test/session-search.test.ts` | Delete or shrink to wrapper tests. Full search behavior now belongs to `improvement-kit/test/session-search.test.ts`. |
| `agent/extensions/pam/test/schema-form.test.ts` | Delete or keep only a compatibility-shim test. Full behavior belongs to Improvement Kit tests. |
| `agent/extensions/pam/test/improvement-kit-compat.test.ts` | Keep; this should become the main PAM compatibility coverage. |
| PAM tests that assert `learningCandidates`, `learningProposals`, `annotations` in MeshStore | **Remove/update.** MeshStore mirrors have been deleted; PAM compatibility tests should assert Improvement Kit feedback records, candidates, and proposals instead. |

## PAM code that should be deleted or reduced

### Safe to delete after importers are updated

- `agent/extensions/pam/src/session-search.ts` — now only a compatibility shim; delete in a future breaking PAM release if wrapper imports are no longer needed.
- Most of `agent/extensions/pam/test/session-search.test.ts` — shrunk to wrapper smoke coverage; full behavior belongs to Improvement Kit tests.

### Reduce to wrappers, not full implementations

- `agent/extensions/pam/src/services/improvement.ts` — keep exported `improveService`, `protocolService`, `buildThinkMessage` for compatibility, but delete legacy JSONL-first behavior.
- `agent/extensions/pam/src/services/sessions.ts` — keep `parseSessionService` if PAM needs it; keep `sessionFindService` wrapper if old CLI/UI needs it. Delete generic search implementation and legacy recording unless mirror mode remains.
- `agent/extensions/pam/src/registerGovernanceTools.ts` — keep only `pam_record_insight` wrapper or delete the file entirely if dropping the PAM-specific tool.
- `agent/extensions/pam/src/ui/schemaForm.ts` — keep as wrapper or delete after updating all callers to direct Improvement Kit imports.
- `agent/extensions/pam/src/learning.ts` — keep only audit-to-candidate adapter and artifact-mirroring if still needed; delete lifecycle/state-machine code.
- `agent/extensions/pam/src/services/learning.ts` — keep compatibility wrappers only.

### Completed: MeshStore mirror deletion

The final breaking cleanup removed the legacy MeshStore mirror state and APIs after a defensive import into Improvement Kit:

- `AnnotationRecord`, `LearningCandidate`, and `LearningProposal` were removed from PAM governance types.
- `annotations`, `learningCandidates`, and `learningProposals` were removed from `MeshState` and from `agent/pam/state.json`.
- JSON/SQLite backends no longer initialize/repair those fields and defensively strip them from old snapshots.
- Event-log replay no longer projects `annotation.created`, `learning.candidate.upserted`, or `learning.proposal.*` into PAM state.
- `GovernanceRepo.createAnnotation()`, `upsertLearningCandidate()`, `recordLearningProposal()`, and `listLearningCandidates()` were removed.

## What PAM should keep

Do not move/delete these because they are PAM-specific rather than generic Improvement Kit functionality:

- Durable runtime/MeshStore for agents, runs, tasks, invocations, messages, artifacts, policies, registry, and projections.
- PAM audit extraction and operational reports, except generic learning lifecycle storage.
- PAM inquiries and gate decisions.
- Ralph/RLM/standard loop orchestration.
- PAM command namespace (`/pam ...`) and compatibility aliases, if backwards compatibility is desired.
- PAM-specific tools for agents, dispatch, registry, artifacts, schema validation, queue/status/run operations.

## Recommended migration order

1. **Done:** Split Improvement Kit SDK from installer side effects.
2. **Done:** Update `pam/src/integrations/improvementKit.ts` to use the side-effect-free accessor.
3. **Done:** Replace PAM session-search implementation use in `registerOpsTools.ts` and `sdkDispatch.ts` with Improvement Kit session search/excerpt delegation.
4. Shrink `pam/src/session-search.ts` and `pam/test/session-search.test.ts` further if compatibility coverage can move fully to Improvement Kit.
5. Centralize PAM feedback UI/tool/CLI wrappers through `services/improvement.ts` and `services/sessions.ts`.
6. **Done/superseded:** Legacy MeshStore annotation/learning mirrors were removed after one-time import. `PAM_FEEDBACK_LEGACY_MIRROR` remains only for old feedback JSONL compatibility where present and does not recreate MeshStore mirrors.
7. **Done:** `learning.ts` keeps PAM audit extraction/proposal artifact export while using `kit.improvements` for lifecycle and storage.
8. **Done/updated:** Docs and compatibility tests reflect Improvement Kit as the sole source for PAM feedback annotations and learning lifecycle.
