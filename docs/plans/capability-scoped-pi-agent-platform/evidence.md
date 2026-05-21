# Evidence

## Repository/path evidence

Commands run from `/Users/oneopane/Documents/code/pi-extensions/packages/pam` verified:

- `git rev-parse --show-toplevel` and `jj root` both reported `/Users/oneopane/Documents/code/pi-extensions`.
- Repo-root `docs/plans/` exists.
- `docs/plans/capability-scoped-pi-agent-platform/` did not exist before this RFC.
- Current working copy contains many active changes and generated e2e logs; this RFC avoided modifying non-documentation files.

## Required docs read

### PAM vs pi-subagents

Path: `packages/pam/docs/pam-vs-pi-subagents-architecture.md`

Key evidence:

- PAM is described as a Pi-native, typed, durable, role-neutral TypeScript agent runtime and composition SDK.
- PAM owns typed registry, runtime execution, durable store/event log, policy/manifests, tools/UI.
- `pi-subagents` is described as ergonomic role-based child Pi session delegation.
- The doc recommends complementary use and identifies data model mismatch.

### Compact LLM API

Path: `packages/pam/docs/compact-llm-api.md`

Key evidence:

- Compact tools: `pam_run`, `pam_jobs`, `pam_flow`, `pam_registry_compact`, `pam_doctor`, `pam_artifacts`.
- Tool-surface modes: `compact`, `full`, `both`.
- Natural workflow compilation requires configured compiler/test response/injected compiler and should not silently treat natural language as TypeScript.

### TypeScript workflow compiler

Path: `packages/pam/docs/typescript-workflow-compiler.md`

Key evidence:

- `pam_flow` supports `preview`, `run`, and `draft`.
- Natural run requires preview hash or explicit ephemeral approval.
- Safety constraints disallow imports, arbitrary globals, dynamic import, classes, constructors, and imperative loops.

### PAM pi-subagents upgrade plan

Paths:

- `packages/pam/docs/plans/pam-pi-subagents-upgrade/index.md`
- `packages/pam/docs/plans/pam-pi-subagents-upgrade/design.md`
- `packages/pam/docs/plans/pam-pi-subagents-upgrade/plan.md`

Key evidence:

- Existing plan is PAM-specific and focuses on compact API, workflow compiler, doctor, UX, and integration architecture.
- It explicitly says not to add a `pi-subagents` clone or duplicate runtime.
- Implementation steps already cover compact facades, workflow compiler, doctor, artifacts, tool-surface mode, commands, and e2e.

### Shared Pi session index

Paths:

- `docs/plans/shared-pi-session-index/design.md`
- `docs/plans/shared-pi-session-index/plan.md`

Key evidence:

- Pi JSONL session files remain canonical.
- Shared module indexes and annotates sessions; physical session-dir layout is optional.
- Proposed `PiSessionIndexRecord` includes `namespace`, `ownerKind`, `ownerId`, `purpose`, `labels`, and `links`.
- Store supports register/annotate/link/query/resolve/rebuild.
- PAM integration point is SDK dispatch session creation/opening.

### Prompt Workbench Codex structured-output adapters

Paths:

- `docs/plans/prompt-workbench-codex-structured-output-adapters/design.md`
- `docs/plans/prompt-workbench-codex-structured-output-adapters/plan.md`

Key evidence:

- Provider-specific adapters are centralized under shared structured-output adapters.
- Prompt Workbench initially allowlists `openai-codex-responses`.
- Codex forced tool choice uses public `onPayload` to set `tool_choice`.
- Prompt Workbench should sanitize/drop malformed optional artifact fields; PAM should remain strict.

## Additional related docs read

### Prompt Workbench shared prompt substrate

Paths:

- `docs/plans/prompt-workbench-shared-prompt/README.md`
- `docs/plans/prompt-workbench-shared-prompt/04-pam-boundaries.md`

Key evidence:

- Core invariant: Prompt Workbench prepares prompts/artifacts; shared prompt materializes prompt assets; PAM executes approved agents/programs.
- Shared prompt v1 is data-only and must not execute trusted TypeScript callbacks.
- Prompt Workbench should not depend on PAM runtime APIs for normal prompt-preparation flows.
- Future safe bridge into PAM must preserve draft/approval boundaries.

### Shared structured-output resolver

Paths:

- `docs/plans/shared-structured-output-resolver/design.md`
- `docs/plans/shared-structured-output-resolver/plan.md`

Key evidence:

- Shared resolver handles final structured output capture, not general tool execution.
- Capture methods distinguish provider tool calls, synthesized tool output, assistant text fallback, and repair fallback.
- Fallback parsed text is not executed as a tool.
- PAM keeps schema validation; Prompt Workbench can synthesize/sanitize authoring artifacts.

## Required source files read

### Shared structured-output adapters

Paths:

- `packages/shared/src/structured-output/adapters/types.ts`
- `packages/shared/src/structured-output/adapters/registry.ts`
- `packages/shared/src/structured-output/adapters/codex-responses.ts`

Important symbols/contracts:

- `StructuredOutputAdapterStrategy`
- `StructuredOutputAdapterConfidence`
- `StructuredOutputAdapterModel`
- `StructuredOutputAdapterMetadata`
- `StructuredOutputAdapter`
- `StructuredOutputAdapterResolutionResult`
- `resolveStructuredOutputAdapter()`
- `structuredOutputAdapters`
- `structuredOutputAdapterMetadata()`
- `codexResponsesStructuredOutputAdapter`

### Shared Pi session index

Paths:

- `packages/shared/src/pi/session-index/types.ts`
- `packages/shared/src/pi/session-index/index.ts`
- `packages/shared/src/pi/session-index/adapters.ts`

Important symbols/contracts:

- `PiSessionIndexRecord`
- `PiSessionLink`
- `PiSessionIndexState`
- `PiSessionRegisterInput`
- `PiSessionAnnotateInput`
- `PiSessionQuery`
- `IndexedPiSessionMetadata`
- `PiSessionIndexStore`
- `queryPiSessions()`
- `resolvePiSessionRef()`
- `rebuildPiSessionIndex()`
- `registerSessionManager()`
- `createIndexedPiSessionManager()`
- `registerJsonModeSession()`
- `registerRpcSessionState()`

### PAM compact facade

Paths:

- `packages/pam/src/facade/registerFacadeTools.ts`
- `packages/pam/src/facade/types.ts`
- `packages/pam/src/facade/schemas.ts`

Important symbols/contracts:

- `registerFacadeTools()`
- `PamRunParams`
- `PamFlowParams`
- `PamJobsParams`
- `PamDoctorParams`
- `PamArtifactsParams`
- `PamFacadeToolResult`
- registered tools: `pam_run`, `pam_flow`, `pam_registry_compact`, `pam_artifacts`, `pam_doctor`, `pam_jobs`.

## Optional/source evidence read

### PAM dispatch and policy

Paths:

- `packages/pam/index.ts`
- `packages/pam/src/registerSupport.ts`
- `packages/pam/src/core/types/policy.ts`
- `packages/pam/src/core/types/runtime.ts`
- `packages/pam/src/core/policy/compiler.ts`
- `packages/pam/src/sdkDispatch.ts`
- `packages/pam/src/core/runtime/modelExecutor.ts`

Important symbols/contracts:

- `PamToolSurface`
- `pamToolSurface()`
- `ExecutionPolicy`
- `EffectivePolicy`
- `AgentRecord`
- `AgentSessionRef`
- `InvocationManifest`
- `availableToolsForEffectivePolicy()`
- `compileEffectivePolicy()`
- `dispatchTaskWithSdk()`
- `createSdkTools()`
- `createPamCustomTools()`
- `registerPamSdkSession()`
- `runModelExecutor()`

Refinement found:

- `ExecutionPolicy` already models extension policy (`extensions`, `extensionAllowlist`), but `sdkDispatch.ts` currently concretely applies tool selection more than extension/resource-loader restriction.

### PAM workflows/doctor

Paths:

- `packages/pam/src/workflows/types.ts`
- `packages/pam/src/workflows/tsValidator.ts`
- `packages/pam/src/workflows/naturalCompiler.ts`
- `packages/pam/src/facade/flowFacade.ts`
- `packages/pam/src/doctor/types.ts`

Important symbols/contracts:

- `PamAdhocWorkflowContext`
- `PamWorkflowPreview`
- `PamWorkflowValidationResult`
- `validatePamWorkflowTypeScript()`
- `compileNaturalWorkflow()`
- `pamFlowFacadeService()`
- `PamDoctorItem`
- `PamDoctorReport`

### Prompt Workbench

Paths:

- `packages/prompt-workbench/model.ts`
- `packages/prompt-workbench/artifact-flow.ts`
- `packages/prompt-workbench/manifest.ts`
- `packages/prompt-workbench/recipe-loader.ts`
- `packages/prompt-workbench/recipe-adapter.ts`

Important symbols/contracts:

- `PROMPT_WORKBENCH_OUTPUT_TOOL_NAME`
- `PROMPT_WORKBENCH_OUTPUT_TOOL`
- `resolvePromptWorkbenchStructuredOutputAdapter()`
- `extractPromptWorkbenchStructuredOutput()`
- `generateImprovedPrompt()`
- `extractPromptArtifactDraft()`
- `normalizePromptArtifactDraft()`
- `createWorkbenchGenerationManifest()`
- `loadPromptRecipes()`
- `templateToRecipe()` / `recipeToPromptTemplate()`

### Hunkdiff

Paths:

- `packages/hunkdiff/pi-extension/index.ts`
- `packages/hunkdiff/skills/hunk-review/SKILL.md`

Important evidence:

- Hunkdiff registers focused `hunk_session_*` tools.
- Skill instructs agents not to run interactive Hunk commands directly.

### Improvement Kit

Path: `packages/improvement-kit/README.md`

Important evidence:

- Improvement Kit is generic feedback/forms/proposals substrate.
- PAM-specific orchestration remains in PAM.

### Dummy Model

Paths:

- `packages/dummy-model/README.md`
- `packages/dummy-model/src/provider.ts`

Important symbols/contracts:

- provider/model/API: `dummy` / `rulebot` / `dummy-rule-stream`
- `DUMMY_API`
- `createDummyStream()`
- deterministic response actions for text/thinking/toolCall/error/delay.

## Pi platform docs read

Paths:

- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/session-format.md`
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sessions.md`

Important evidence:

- Extensions register tools with `pi.registerTool()` and can update active tools with `pi.setActiveTools(names)`.
- `createAgentSession({ tools: [...] })` selects enabled tools.
- `customTools` can be passed directly.
- `DefaultResourceLoader` can be configured; custom `ResourceLoader` can replace default discovery.
- Sessions are JSONL files with `SessionHeader` and tree entries.
- `SessionManager` exposes create/open/continue/fork/list APIs.

## Claims verified from prior handoff

| Claim | Result |
|---|---|
| Shared structured-output resolver exists. | Verified in `packages/shared/src/structured-output/*`. |
| Provider-specific adapters are centralized. | Verified in `packages/shared/src/structured-output/adapters/*`. |
| Shared Pi session index exists. | Verified in `packages/shared/src/pi/session-index/*`. |
| PAM compact/facade tools exist. | Verified in `packages/pam/src/facade/*`. |
| PAM workflow compiler/validator exists. | Verified in `packages/pam/src/workflows/*`. |
| PAM doctor framework exists. | Verified in `packages/pam/src/doctor/*`. |
| Prompt Workbench uses shared structured-output adapter/resolver. | Verified in `packages/prompt-workbench/model.ts`. |
| Prompt Workbench uses shared prompt artifacts/recipes. | Verified in `artifact-flow.ts`, `recipe-loader.ts`, `recipe-adapter.ts`. |
| Hunkdiff is a relevant session-aware extension. | Verified in Hunk Pi extension and skill. |
| Dummy Model is deterministic validation infrastructure. | Verified in README/provider. |
| Per-session tool variation is feasible in Pi. | Verified in Pi SDK/extension docs. |

## Contradictions or caveats

No contradiction to the handoff was found.

Caveat: exact implementation of extension allowlists in PAM child sessions remains future work. Pi supports resource-loader control, but PAM `dispatchTaskWithSdk()` currently applies tool selection more directly than extension/resource-loader isolation.
