# 03 — File-level change plan

This is an implementation plan for future code changes. This RFC does not implement code.

## `packages/shared`

### Current files/contracts

| Path | Current role | Expected changes |
|---|---|---|
| `packages/shared/package.json` | Exports `./forms`, `./prompt`, `./structured-output`, `./pi/session-index`. | Keep exports stable. Add only non-breaking exports if a shared capability annotation type becomes necessary. |
| `packages/shared/src/forms/types.ts` | Zod-backed form contracts: `SchemaFormOptions`, `FormResult`, `CompiledForm`. | No architecture change; keep forms as shared substrate for PAM/Improvement Kit/Product UX. |
| `packages/shared/src/prompt/artifacts.ts` | `PromptArtifactDraft`, `PromptArtifact`, sanitation/render/lint helpers. | Keep Prompt Workbench tolerant sanitation here; do not let PAM import tolerant sanitation for typed final outputs. Add explicit PAM export artifact type only if multiple packages need it. |
| `packages/shared/src/prompt/recipe-types.ts` | Data-only `PromptRecipe` contract. | Keep data-only. Do not add executable plugin callbacks. |
| `packages/shared/src/structured-output/resolve.ts` | Shared final structured-output resolver. | Continue supporting caller-owned strictness/tolerance. Add tests for any new provider behaviors. |
| `packages/shared/src/structured-output/adapters/types.ts` | Provider adapter contract. | Keep provider-specific behavior centralized. If adding providers, extend this directory only. |
| `packages/shared/src/structured-output/adapters/registry.ts` | Central adapter registry and allowlist resolution. | Add future adapters here; keep consumer-specific allowlists in consumers. |
| `packages/shared/src/structured-output/adapters/codex-responses.ts` | Codex Responses payload hook adapter. | No change except regression tests/docs. |
| `packages/shared/src/pi/session-index/types.ts` | Session index record/store/query types. | v1: document label convention for capability profile metadata. v1.1: add optional `capabilityProfile` annotation only if label convention becomes insufficient. |
| `packages/shared/src/pi/session-index/adapters.ts` | SDK/RPC/JSON-mode registration helpers. | Add helper convenience for capability labels if repeated by PAM/Hunkdiff. Do not add PAM enforcement logic. |
| `packages/shared/src/pi/session-index/index.ts` | Public session-index barrel/helpers. | Export any optional helper types only after they stabilize. |
| `packages/shared/src/pi/index.ts` | Pi barrel. | If adding helper namespace, preserve existing `sessionIndex` export. |

### New shared files only if justified

| Candidate path | Purpose | Dependency rule |
|---|---|---|
| `packages/shared/src/pi/session-index/capability-profile.ts` | Optional typed annotation helper for index labels/profile metadata. | Must not import PAM. |
| `packages/shared/test/pi-session-capability-profile.test.ts` | Tests for annotation serialization/query if formalized. | Shared-only fixtures. |

## `packages/pam`

### Current files/contracts

| Path | Current role | Expected changes |
|---|---|---|
| `packages/pam/index.ts` | Extension entrypoint; registers tool surfaces and global policy hook. | Keep `PAM_TOOL_SURFACE` support. Add session-profile startup checks only if needed. |
| `packages/pam/src/registerSupport.ts` | Store helpers, `PamToolSurface`, Pi service context helpers. | Add config parsing for default capability profile IDs if simple. Avoid broad runtime logic here. |
| `packages/pam/src/facade/registerFacadeTools.ts` | Registers compact tools. | Use profile-aware prompt guidance. Ensure coordinator sessions do not imply child sessions inherit all compact tools. |
| `packages/pam/src/facade/types.ts` / `schemas.ts` | Compact LLM-facing tool contracts. | Add optional profile/policy fields only if user-facing profile selection is required. Avoid exposing low-level tool envelopes by default. |
| `packages/pam/src/facade/runFacade.ts` | `pam_run` routing over typed/freeform/background paths. | Route through profile resolution. Return selected profile/session-index summary in `details`. |
| `packages/pam/src/facade/flowFacade.ts` | `pam_flow` preview/run/draft. | Use profile resolution for ephemeral workflow child calls. Preserve preview-hash safety. |
| `packages/pam/src/facade/jobsFacade.ts` | `pam_jobs` background control. | Include profile/session-index refs in status output when available. |
| `packages/pam/src/doctor/*` | Read-only diagnostics. | Add capability-profile doctor checks: effective tools, extension loader, session index registration, manifest consistency. |
| `packages/pam/src/core/types/policy.ts` | `ExecutionPolicy` / `EffectivePolicy`. | Reuse `tools`, `toolAllowlist`, `extensions`, `extensionAllowlist`; add profile ID only if policy snapshots need it. |
| `packages/pam/src/core/policy/compiler.ts` | Compiles effective policy and available tools. | Merge profile defaults before request/agent overrides. Include extension allowlist in manifest snapshot. |
| `packages/pam/src/core/types/runtime.ts` | `AgentRecord`, `AgentSessionRef`, `InvocationManifest`, runtime records. | Promote current `AgentRecord.profile?` into a real profile ID contract. Add optional session profile snapshot/ref to `AgentSessionRef` or manifest. |
| `packages/pam/src/core/runtime/modelExecutor.ts` | Durable model-backed execution and session binding update. | Pass profile-resolved policy/session launch config to SDK dispatch. Persist profile/session-index info. |
| `packages/pam/src/sdkDispatch.ts` | Pi SDK dispatch; current concrete tool selection and session-index registration. | Main implementation hotspot: add profile-to-SDK args, restricted resource loader, active tool verification, extension allowlist enforcement, profile labels in `registerPamSdkSession()`. |
| `packages/pam/src/core/runtime/manifest.ts` / `packages/pam/src/invocationManifest.ts` | Manifest generation/snapshots. | Record profile ID, active tools, custom tools, extension allowlist, resource-loader mode, session-index record hash/ref. |
| `packages/pam/src/workflows/*` | TypeScript workflow compiler/validator/runner/draft path. | Ensure generated `ctx.flow.call/spawn` resolves per-step profiles/policies. Keep natural run preview requirements. |
| `packages/pam/src/ui/pamToolBoxProfiles.ts` / `src/ui/renderers.ts` | Tool rendering/profiles. | Render capability/profile/session refs compactly. |
| `packages/pam/resources/skills/pam-orchestration/SKILL.md` | Agent-facing PAM instructions. | Update guidance: compact by default; child sessions receive scoped tools; do not assume granular tools everywhere. |

### Recommended new PAM files

| Candidate path | Purpose |
|---|---|
| `packages/pam/src/core/sessionProfiles/types.ts` | `SessionCapabilityProfile`, profile IDs, launch envelope, validation diagnostics. |
| `packages/pam/src/core/sessionProfiles/builtin.ts` | Built-in profiles such as coordinator, worker-readonly, worker-edit, worker-shell, reviewer, prompt-authoring, e2e. |
| `packages/pam/src/core/sessionProfiles/resolve.ts` | Merge agent defaults, policy, request overrides, and profile defaults. |
| `packages/pam/src/core/sessionProfiles/piSdk.ts` | Convert resolved profile to Pi SDK `tools`, `customTools`, `ResourceLoader`, model/thinking/session args. |
| `packages/pam/src/core/sessionProfiles/verify.ts` | Compare `session.agent.state.tools` / SDK active tools to expected envelope after startup. |
| `packages/pam/src/core/sessionProfiles/index.ts` | Public internal barrel. |
| `packages/pam/test/session-profiles.test.ts` | Unit tests for profile resolution and SDK arg derivation. |
| `packages/pam/test/session-profile-sdk-dispatch.test.ts` | Fake SDK dispatch tests for tool/custom-tool/resource-loader behavior. |
| `packages/pam/test/session-profile-doctor.test.ts` | Doctor checks for profile drift and index registration. |

## `packages/prompt-workbench`

### Current files/contracts

| Path | Current role | Expected changes |
|---|---|---|
| `packages/prompt-workbench/model.ts` | Structured generation stream, adapter selection, Workbench output validation. | Keep using shared adapter registry. Do not add direct PAM registry mutation. |
| `packages/prompt-workbench/artifact-flow.ts` | Extracts and normalizes prompt artifacts. | Use as source for explicit PAM export/materialization. Preserve artifact draft approval state. |
| `packages/prompt-workbench/manifest.ts` | Generation/capture manifest metadata. | Include any PAM export/materialization refs as downstream metadata, not execution records. |
| `packages/prompt-workbench/recipe-loader.ts` | External recipe loading/validation. | No change for PAM bridge except optional recipes that produce PAM draft specs. |
| `packages/prompt-workbench/recipe-adapter.ts` | Legacy template ↔ shared recipe bridge. | No PAM dependency. |
| `packages/prompt-workbench/index.ts` | Extension command/tool registration. | Add explicit export command only if UX needs it; command should call a PAM tool/service boundary, not internal PAM modules. |

### Recommended new Prompt Workbench files

| Candidate path | Purpose |
|---|---|
| `packages/prompt-workbench/pam-export.ts` | Pure data conversion from `PromptArtifact` to PAM draft/export request shapes. No PAM runtime import unless explicitly accepted. |
| `packages/prompt-workbench/test/pam-export.test.ts` | Tests for prompt artifact → draft/export payload conversion. |
| `packages/prompt-workbench/docs/pam-export.md` | User-facing explicit export/materialize flow. |

## `packages/hunkdiff`

| Path | Current role | Expected changes |
|---|---|---|
| `packages/hunkdiff/pi-extension/index.ts` | Registers Hunk live review tools. | Optionally annotate shared Pi session index when tools execute, using current Pi `ctx.sessionManager` and Hunk session metadata. |
| `packages/hunkdiff/pi-extension/schemas.ts` | Hunk tool schemas. | No capability change required except optional profile labels. |
| `packages/hunkdiff/skills/hunk-review/SKILL.md` | Agent workflow guidance. | Add note that reviewer sessions may be capability-scoped and may not have write tools. |
| `packages/hunkdiff/test/*` | Hunk extension tests. | Add tests with mocked `registerSessionManager()` if integration is implemented. |

## `packages/improvement-kit`

| Path | Current role | Expected changes |
|---|---|---|
| `packages/improvement-kit/README.md` | Defines generic feedback/forms/proposals boundaries. | No runtime ownership changes. Optionally document that capability-profile feedback can be recorded as generic evidence. |
| `packages/improvement-kit/src/domains/autodiscovery.ts` | Auto-discovers extension tool/command sources. | Could help profile doctors inspect extension surfaces, but PAM should not depend on it for enforcement. |

## `packages/dummy-model`

| Path | Current role | Expected changes |
|---|---|---|
| `packages/dummy-model/README.md` | Deterministic provider docs. | Add capability-profile fixture examples if tests need them. |
| `packages/dummy-model/src/provider.ts` | Rule-based stream/tool-call provider. | No architecture changes. |
| `packages/dummy-model/test/sdk-integration.test.ts` | SDK integration patterns. | Add profile/e2e tests covering selected tool sets and session indexing. |

## Repository root docs/tests/scripts

| Path | Expected changes |
|---|---|
| `docs/plans/capability-scoped-pi-agent-platform/` | This RFC package only. |
| `docs/plans/shared-pi-session-index/*` | Reference from this RFC; update only if session-index contract changes. |
| `docs/plans/prompt-workbench-codex-structured-output-adapters/*` | Reference from this RFC; update only for future adapter changes. |
| `packages/pam/docs/compact-llm-api.md` | Add short note about capability-scoped sessions once implemented. |
| `packages/pam/docs/typescript-workflow-compiler.md` | Add per-step profile/policy guidance once implemented. |
| Root `package.json` scripts | Existing typecheck/test scripts are sufficient; add e2e script only if missing for capability profiles. |

## Files not to change for this architecture

- Do not move PAM runtime records into `packages/shared`.
- Do not move Prompt Workbench UI/model streaming into `packages/shared`.
- Do not make Hunk daemon sessions first-class PAM objects.
- Do not add provider adapters inside consumers; use `packages/shared/src/structured-output/adapters/`.
