# 01 — Context and existing system

## Repository/documentation placement

Verified repository root: `/Users/oneopane/Documents/code/pi-extensions`.

- Repo-root `docs/plans/` exists.
- `docs/plans/capability-scoped-pi-agent-platform/` did not exist before this RFC.
- Because this architecture spans multiple packages, this RFC is a new repo-root umbrella plan.
- Existing related plans remain referenced sub-plans:
  - `packages/pam/docs/plans/pam-pi-subagents-upgrade/`
  - `docs/plans/shared-pi-session-index/`
  - `docs/plans/prompt-workbench-codex-structured-output-adapters/`
  - `docs/plans/prompt-workbench-shared-prompt/`

## Current architecture summary

### `@oneopane/shared`

`packages/shared/package.json` already exports shared module surfaces:

- `@oneopane/shared/forms`
- `@oneopane/shared/prompt`
- `@oneopane/shared/structured-output`
- `@oneopane/shared/pi/session-index`

Important verified contracts:

- `packages/shared/src/forms/types.ts`
  - `SchemaFormOptions` states `schema?: unknown` is a Zod schema and that Zod is the only supported validation/schema path.
  - `FormResult`, `CompiledForm`, `FormCapabilities`, and `WizardOptions` are reusable UI/form contracts.
- `packages/shared/src/prompt/artifacts.ts`
  - Defines `PromptArtifactDraft`, `PromptArtifact`, `PromptArtifactRef`, `PromptTargetProfileId`, `sanitizePromptArtifactDraft()`, `validatePromptArtifactDraft()`, `renderPromptArtifact()`, and `lintPromptArtifact()`.
  - Prompt artifacts have explicit draft/review/export state via `PromptArtifactApprovalState`.
- `packages/shared/src/prompt/recipe-types.ts`
  - Defines data-only `PromptRecipe`, `RecipeCommandSpec`, `RecipeTargetSpec`, and recipe validation issues.
- `packages/shared/src/structured-output/index.ts`
  - Exports resolver/types/tool choice/message extraction plus adapter APIs.
  - Module comment states fallback-parsed text is never executed as a tool.
- `packages/shared/src/structured-output/adapters/types.ts`
  - Defines `StructuredOutputAdapter`, `StructuredOutputAdapterStrategy`, `StructuredOutputAdapterMetadata`, and `StructuredOutputAdapterResolutionResult`.
- `packages/shared/src/structured-output/adapters/registry.ts`
  - `structuredOutputAdapters` currently includes `codexResponsesStructuredOutputAdapter`.
  - `resolveStructuredOutputAdapter(model, { allowedAdapterIds })` centralizes adapter selection and unsupported diagnostics.
- `packages/shared/src/structured-output/adapters/codex-responses.ts`
  - `codexResponsesStructuredOutputAdapter` matches `model.api === "openai-codex-responses"`.
  - It uses `onPayload` to set `payload.tool_choice = { type: "function", name: toolName }`.
- `packages/shared/src/pi/session-index/types.ts`
  - `PiSessionIndexRecord` already supports `namespace`, `ownerKind`, `ownerId`, `purpose`, `labels`, and `links`.
  - `PiSessionIndexStore` supports `register`, `annotate`, `link`, `query`, `resolve`, and `rebuild`.
- `packages/shared/src/pi/session-index/adapters.ts`
  - `registerSessionManager()` registers SDK sessions.
  - `registerJsonModeSession()` and `registerRpcSessionState()` support subprocess/RPC integration.

Implication: shared already contains most substrate required by this architecture. The missing piece is a small, consistently used capability-profile annotation convention for sessions and tools.

### PAM

PAM is documented as a typed durable runtime in `packages/pam/docs/pam-vs-pi-subagents-architecture.md`:

- typed registry via `defineAgent`, `defineCompositeAgent`, `definePolicy`, `definePrompt`;
- durable runs/tasks/invocations/events/manifests/messages;
- model-backed agents through Pi SDK sessions;
- composite agents through the flow runtime;
- first-class policy/manifests/audit/lineage;
- role-neutral core: roles are trusted-local TypeScript definitions, not baked into PAM.

Current implementation evidence:

- `packages/pam/index.ts`
  - registers Improvement Kit domain integration;
  - registers core/ops tools only when `pamToolSurface()` is `full` or `both`;
  - registers facade/compact tools when `pamToolSurface()` is `compact` or `both`;
  - registers UI;
  - installs a global `tool_call` policy hook through `evaluateToolPolicy()` and `recordPolicyDecision()`.
- `packages/pam/src/registerSupport.ts`
  - defines `PamToolSurface = "compact" | "full" | "both"`;
  - `pamToolSurface()` reads `PAM_TOOL_SURFACE`, defaulting to `both`.
- `packages/pam/src/facade/registerFacadeTools.ts`
  - registers compact tools: `pam_run`, `pam_flow`, `pam_registry_compact`, `pam_artifacts`, `pam_doctor`, `pam_jobs`.
- `packages/pam/src/facade/types.ts` and `packages/pam/src/facade/schemas.ts`
  - define compact LLM-facing tool contracts.
- `packages/pam/src/core/types/runtime.ts`
  - `AgentRecord` has `role`, `profile?`, `capabilities?`, `executionPolicy?`, and `session: AgentSessionRef`.
  - `AgentSessionRef` can carry `sessionPath`, `sessionRoot`, `bindingStatus`, `interactable`, and `index`.
  - `InvocationManifest` records `availableTools`, `policyId`, hashes, model config, and refs.
- `packages/pam/src/core/types/policy.ts`
  - `ExecutionPolicy` already contains `extensions?: "normal" | "none" | "allowlist"`, `extensionAllowlist?`, `tools?: "normal" | "none" | "allowlist"`, and `toolAllowlist?`.
- `packages/pam/src/core/policy/compiler.ts`
  - `availableToolsForEffectivePolicy()` maps policies to built-in tool names.
  - `compileEffectivePolicy()` produces `EffectivePolicy.availableTools` and manifest snapshots.
- `packages/pam/src/sdkDispatch.ts`
  - `dispatchTaskWithSdk()` calls Pi SDK `createAgentSession({ cwd, sessionManager, ...modelConfig, tools, customTools })`.
  - `createSdkTools()` maps PAM effective policy to Pi built-in tool selection.
  - `createPamCustomTools()` can expose PAM custom tools such as `pam_session_search`, `pam_session_excerpt`, refs/artifact query tools, and `pam_final_output`.
  - `registerPamSdkSession()` indexes created/opened sessions via shared `registerSessionManager()` with `namespace: "pam"`, owner, purpose, labels, and links.
- `packages/pam/src/core/runtime/modelExecutor.ts`
  - `runModelExecutor()` normalizes policy, starts dispatch, finalizes structured output, updates `AgentSessionRef`, and records durable dispatch events.

Important current gap: PAM policy already models extension exposure, but `dispatchTaskWithSdk()` currently constrains selected tools more concretely than extension loading/side effects. A capability-scoped implementation should restrict both active tools and loaded/resource-discovered extensions.

### Pi platform capabilities

Verified Pi docs:

- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md`
  - extensions can register tools with `pi.registerTool()`;
  - `pi.getActiveTools()`, `pi.getAllTools()`, and `pi.setActiveTools(names)` manage active tools at runtime;
  - custom tools use `promptSnippet` and `promptGuidelines` only while active;
  - `--no-builtin-tools` exists for CLI startup without built-in tools.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`
  - `createAgentSession({ tools: [...] })` selects built-in tools;
  - `customTools` are combined with extension-registered tools;
  - if `tools` is provided, custom/extension tool names must be included to be enabled;
  - `DefaultResourceLoader` can be configured with `additionalExtensionPaths` and `extensionFactories`;
  - custom `ResourceLoader` can override resource discovery entirely.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/session-format.md`
  - Pi sessions are JSONL files with a first-line `SessionHeader` containing `id`, `cwd`, `timestamp`, and optional `parentSession`;
  - entries form a tree through `id` / `parentId`;
  - `SessionManager.create(cwd, sessionDir?)`, `open`, `continueRecent`, `forkFrom`, `list`, and `listAll` are public APIs.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sessions.md`
  - sessions are stored under `~/.pi/agent/sessions/` by default;
  - `/tree` branches within one file, `/fork` and `/clone` create new files.

Implication: per-session tool variation is feasible through SDK `tools`, `customTools`, custom/restricted resource loaders, and runtime `pi.setActiveTools()`. Extension side effects still require explicit resource-loader control, not only active-tool filtering.

### Prompt Workbench

Prompt Workbench is already moving toward shared contracts:

- `packages/prompt-workbench/recipe-loader.ts`
  - loads external recipe files;
  - validates through shared `validatePromptRecipe()`;
  - attaches `PromptAssetSource` metadata.
- `packages/prompt-workbench/recipe-adapter.ts`
  - bridges legacy Workbench templates and shared `PromptRecipe` values.
- `packages/prompt-workbench/model.ts`
  - selects a shared structured-output adapter via `resolveStructuredOutputAdapter()`;
  - allowlists `openai-codex-responses` for normal structured mode;
  - registers `PROMPT_WORKBENCH_OUTPUT_TOOL`;
  - uses shared `resolveStructuredOutput()` for actual provider tool calls;
  - uses shared `sanitizePromptArtifactDraft()` for permissive Workbench artifact draft sanitation.
- `packages/prompt-workbench/artifact-flow.ts`
  - extracts/sanitizes structured prompt artifact drafts and normalizes them to shared `PromptArtifact`.
- `packages/prompt-workbench/manifest.ts`
  - records adapter id/strategy/confidence, capture method, tool-call counts, synthesis, and sanitized artifact fields.

Existing design docs in `docs/plans/prompt-workbench-shared-prompt/04-pam-boundaries.md` explicitly say:

```text
Prompt Workbench prepares prompts/artifacts.
shared/src/prompt materializes prompt assets and records render provenance.
PAM executes approved agents/programs.
```

They also reject automatic downstream task execution or direct Prompt Workbench dependency on PAM runtime APIs for normal prompt-preparation flows.

### Hunkdiff

`packages/hunkdiff/pi-extension/index.ts` registers live Hunk tools:

- `hunk_session_list`
- `hunk_session_get`
- `hunk_session_context`
- `hunk_session_review`
- `hunk_session_navigate`
- `hunk_session_reload`
- comment add/apply/list/remove/clear tools

`packages/hunkdiff/skills/hunk-review/SKILL.md` tells agents to use those tools and not launch interactive `hunk diff`/`hunk show` from Pi. This is already a capability-focused extension UX. It does not yet write shared Pi session index annotations.

### Improvement Kit

`packages/improvement-kit/README.md` describes Improvement Kit as a generic extension/SDK for durable feedback records, bounded evidence, approval-gated proposals, and schema-driven forms. It explicitly says PAM-specific orchestration, MeshStore runtime objects, loops, agents, runs, tasks, and policies stay in PAM.

### Dummy Model

`packages/dummy-model/README.md` defines a deterministic rule-based provider:

- provider: `dummy`
- model: `rulebot`
- API id: `dummy-rule-stream`

`packages/dummy-model/src/provider.ts` emits deterministic text/thinking/tool-call/error/delay events and supports stable tool call IDs. This is the right substrate for testing capability profiles, tool exposure, structured-output behavior, session indexing, and e2e flows without external LLM APIs.

## Existing constraints and non-goals

Confirmed constraints from code and docs:

- Do not clone `pi-subagents`; PAM should import ergonomics, not runtime model.
- Do not scatter provider-specific structured-output behavior across consumers; use shared adapters.
- Do not expose every PAM/granular tool in every session by default.
- Do not let Prompt Workbench directly mutate active PAM registries.
- Do not make physical session-dir allocation the core session abstraction; Pi JSONL files remain canonical and shared index annotations are sidecars.
- Do not treat natural-language workflow specs as TypeScript without explicit compiler/preview/validation.

## Contradictions found

No direct contradictions to the prior handoff were found.

Notable refinement: PAM already has `ExecutionPolicy.extensions` and `extensionAllowlist`, but current SDK dispatch evidence shows only tool selection is concretely applied through `tools`/`customTools`; extension/resource loading needs additional implementation work to become fully capability-scoped.
