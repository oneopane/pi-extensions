# 02 — Proposed architecture

## Target architecture

```text
┌───────────────────────────────────────────────────────────────────┐
│ Human / LLM / product UI                                           │
│  - /pam compact commands                                           │
│  - Prompt Workbench recipe UX                                      │
│  - Hunk live review UX                                             │
└───────────────────────────────┬───────────────────────────────────┘
                                │ natural ergonomic intent
                                ▼
┌───────────────────────────────────────────────────────────────────┐
│ Thin product/tool layers                                           │
│  prompt-workbench: prompt/artifact authoring                       │
│  hunkdiff: live Hunk control tools                                 │
│  improvement-kit: feedback/forms/governance substrate              │
│  dummy-model: deterministic provider/test extension                │
└───────────────────────────────┬───────────────────────────────────┘
                                │ shared contracts / explicit handoff
                                ▼
┌───────────────────────────────────────────────────────────────────┐
│ @oneopane/shared                                                   │
│  forms | prompt artifacts/recipes | structured-output adapters     │
│  Pi session index | shared refs/artifact/session contracts         │
└───────────────────────────────┬───────────────────────────────────┘
                                │ typed durable orchestration requests
                                ▼
┌───────────────────────────────────────────────────────────────────┐
│ PAM durable control plane                                          │
│  typed agents/composites | runs/tasks/invocations/events           │
│  policy/manifests/audit/lineage | workflow compiler/runtime        │
│  compact LLM-facing tools | capability-profile enforcement         │
└───────────────────────────────┬───────────────────────────────────┘
                                │ launches/resumes constrained nodes
                                ▼
┌───────────────────────────────────────────────────────────────────┐
│ Capability-scoped Pi runtime nodes                                 │
│  each session has purpose/profile/model/tools/extensions/config     │
│  each session is indexed and linked through shared session index    │
└───────────────────────────────────────────────────────────────────┘
```

## Core concepts

### 1. Shared contracts, not shared runtime

`@oneopane/shared` should remain headless and runtime-neutral. It owns data contracts and reusable mechanics:

- forms and schema validation;
- prompt artifacts, recipes, render/materialization provenance;
- structured-output resolver and provider adapters;
- Pi session index records, annotations, relationships, and query APIs;
- minimal reference/session/artifact vocabulary used by multiple extensions.

It must not own:

- PAM runs/tasks/invocations;
- PAM policy enforcement;
- trusted TypeScript execution;
- Prompt Workbench UI/model workflow;
- Hunk daemon lifecycle.

### 2. PAM as durable orchestration/control plane

PAM owns semantics that need governance, persistence, or enforcement:

- typed agents and composite agents;
- draft/approval lifecycle;
- TypeScript workflow compiler/validator/runner;
- runs, tasks, invocations, background jobs, events;
- policies, manifests, tool availability, hashes, audit, lineage;
- final structured output strictness;
- launch/resume of capability-scoped Pi runtime nodes.

PAM should present a compact default interface (`pam_run`, `pam_flow`, `pam_jobs`, `pam_registry_compact`, `pam_doctor`, `pam_artifacts`) while retaining full/granular tools for advanced/debug modes.

### 3. Pi sessions as capability-scoped runtime nodes

A Pi runtime node is a concrete `AgentSession` / JSONL session with a declared purpose and constrained runtime envelope.

A capability profile should answer:

```text
Why does this session exist?
Who owns it?
Which run/task/invocation/agent created it?
Which tools are active?
Which custom tools are available?
Which extensions are loaded?
Which model/thinking/config is used?
Can it mutate files? Can it orchestrate other agents?
How is it indexed and resumed?
```

Current shared `PiSessionIndexRecord` already supports most cross-extension metadata through:

- `namespace`
- `ownerKind`
- `ownerId`
- `purpose`
- `labels`
- `links`

Recommended v1 convention: encode capability-profile metadata in index labels while the shape stabilizes:

```ts
labels: {
  profileId: "pam-worker-readonly.v1",
  profileVersion: "1",
  toolSurface: "worker-readonly",
  policyId: "read-only",
  availableToolsHash: "sha256:...",
  extensionProfileId: "none-or-allowlist-id",
}
```

If multiple packages need typed access to this metadata, add a non-authoritative shared annotation type later, for example:

```ts
interface PiSessionCapabilityAnnotation {
  profileId: string;
  profileVersion?: string;
  purpose?: string;
  toolSurface?: string;
  model?: string;
  toolNames?: string[];
  extensionIds?: string[];
  policyId?: string;
}
```

Shared may store/query this annotation, but PAM remains the enforcer.

## Session launch/enforcement pipeline

Recommended PAM model-backed launch path:

```text
1. Resolve typed agent/composite/policy.
2. Resolve a PAM SessionCapabilityProfile.
3. Compile EffectivePolicy from agent defaults + request policy + profile.
4. Build Pi SDK args:
   - cwd
   - model / thinking level
   - tools: selected built-in/custom/extension tool names
   - customTools: PAM final-output/ref/session tools allowed by profile
   - resourceLoader: restricted loader for allowed extensions/skills/prompts/context
   - sessionManager: create/open/fork as needed
5. Create AgentSession through Pi SDK.
6. Verify active tools against expected profile.
7. Register session in shared Pi session index.
8. Persist PAM AgentSessionRef, manifest, and events with profile/session-index metadata.
9. Enforce tool calls through PAM policy hook/runtime guards.
10. On completion, update durable invocation/task/run state and session-index annotations.
```

### Tool exposure mechanisms verified in Pi

Pi supports multiple levels of tool control:

- SDK `createAgentSession({ tools: [...] })` selects active tools.
- SDK `customTools` passes custom tool definitions.
- Extension tools are only enabled by name when `tools` is provided.
- Extension API `pi.setActiveTools(names)` can change active tools in-session.
- `DefaultResourceLoader` can load specific `additionalExtensionPaths` / `extensionFactories`.
- A custom resource loader can prevent unrelated extension discovery.

Therefore capability-scoped sessions should control both:

1. **active tool set** through `tools`/`customTools`/`setActiveTools`, and
2. **extension side effects** through the resource loader / extension allowlist.

Tool filtering alone is not enough because extension event hooks can still run if an extension is loaded.

## Initial capability profile catalog

These are recommended profiles for implementation and tests. Names are examples; final IDs should be codified in PAM.

| Profile | Purpose | Tools | Extensions | Mutation posture |
|---|---|---|---|---|
| `pam-coordinator.v1` | parent/control-plane session | compact PAM tools, safe artifact/session tools | PAM, Improvement Kit | no direct file mutation by default |
| `pam-worker-readonly.v1` | inspect/research | `read`, `grep`, `find`, `ls`, optional `pam_ref_read` | none or minimal PAM runtime hooks | read-only |
| `pam-worker-edit.v1` | implement code changes | `read`, `grep`, `find`, `ls`, `edit`, `write` | minimal | repo write, no shell |
| `pam-worker-shell.v1` | build/test/debug | built-ins including `bash` under policy | minimal | shell-limited |
| `pam-reviewer.v1` | review code/diffs | read-only plus optional Hunk session tools | Hunkdiff when needed | no file mutation |
| `prompt-authoring.v1` | prompt/artifact authoring | Prompt Workbench tools/commands, forms | Prompt Workbench, shared forms | editor/apply only with explicit user action |
| `e2e-dummy-model.v1` | deterministic tests | fixture-selected tool set | Dummy Model plus target extension | test-scoped |
| `advanced-debug.v1` | operator debugging | full/granular tools | explicit operator allowlist | high-trust only |

Default LLM-facing posture should be compact/coordinator. Child sessions should receive only the tools/profile required for their role.

## Ownership boundaries

### Shared owns

- Minimal cross-extension data vocabulary.
- Provider adapter registry mechanics.
- Structured-output resolution mechanics.
- Prompt artifact/recipe contracts and deterministic materialization.
- Session index storage/query/registration.
- Forms and schema UI contracts.

### PAM owns

- `SessionCapabilityProfile` definition and enforcement.
- Mapping profiles to Pi SDK tool/resource-loader/model/session args.
- Policy compilation, manifests, and runtime guards.
- Durable agent/runs/tasks/invocations/events.
- Workflow compiler and TypeScript execution constraints.
- Strict typed final output validation.
- Profile-specific compact tool exposure.

### Prompt Workbench owns

- Authoring UX and recipe commands.
- Model prompt generation stream.
- Tolerant artifact-draft sanitation for authoring.
- Manifesting generation/capture metadata.
- Explicit export/materialization into PAM draft inputs, not direct activation.

### Hunkdiff owns

- Hunk daemon interaction and live review tooling.
- Hunk-specific command schemas/rendering.
- Optional shared session-index annotation/linking for Pi sessions that use Hunk tooling.

### Improvement Kit owns

- Generic feedback domains, proposals, approval records, forms, and generic session/evidence search.
- It remains a support substrate, not the PAM runtime.

### Dummy Model owns

- Deterministic provider behavior for unit/integration/e2e tests.
- Tool-loop, structured-output, session, and profile validation fixtures.

## Structured-output architecture

Provider-specific structured-output behavior belongs in one shared adapter directory:

```text
packages/shared/src/structured-output/adapters/
  types.ts
  registry.ts
  codex-responses.ts
  future-provider-adapters.ts
```

Current behavior:

- Prompt Workbench uses `resolveStructuredOutputAdapter()` with `allowedAdapterIds: ["openai-codex-responses"]`.
- Codex adapter forces named tool choice through public `onPayload`.
- Shared `resolveStructuredOutput()` extracts actual provider tool calls and can optionally use assistant-text JSON fallback.
- Prompt Workbench allows tolerant sanitation of optional artifact fields.
- PAM remains strict: typed final outputs must match the declared schema, with bounded repair/fallback still schema-validated.

## Prompt Workbench → PAM bridge

Prompt Workbench should partially feed PAM through explicit draft/artifact boundaries.

Safe v1 flow:

```text
rough capture / recipe command
  -> Prompt Workbench structured generation
  -> shared PromptArtifactDraft / PromptArtifact
  -> user reviews artifact and rendered prompt
  -> explicit export/materialize action creates a PAM draft input/artifact
  -> PAM creates draft agent/composite/prompt revision only through its own registry service
  -> PAM approval is required before execution
```

Do not implement automatic registry mutation from Prompt Workbench.

Candidate export targets:

1. Prompt artifact attached to a PAM run or draft artifact.
2. Rendered prompt materialized as a PAM `definePrompt` draft.
3. Agent/composite source draft generated by a PAM-owned draft service.
4. Prompt artifact refs passed to `pam_flow` or `pam_run` as explicit attachments/context.

## Hunkdiff alignment

Hunkdiff is session-aware but has a separate live Hunk daemon/session model. It should not be forced into PAM ownership.

Recommended integration:

- Register/annotate the active Pi session when Hunk tools are used:
  - `namespace: "hunkdiff"` or `namespace: "pam"` depending on caller;
  - `purpose: "reviewer"`;
  - labels such as `hunkSessionId`, `repo`, `reviewMode`;
  - links to PAM run/task/invocation when invoked by PAM.
- Keep Hunk daemon live-session IDs as labels/links, not as replacements for Pi session files.

## Alternatives rejected

1. **Clone `pi-subagents` inside PAM.** Rejected: PAM is typed/durable/governed; `pi-subagents` is ergonomic/process/session-oriented. Borrow UX, not runtime.
2. **Put enforcement in shared.** Rejected: shared should not own policy, manifests, trust, or runtime execution.
3. **Make Prompt Workbench directly mutate PAM registry.** Rejected: preserves explicit draft/approval lifecycle.
4. **Expose every tool in every session.** Rejected: user preference and safety requirements require varied tool availability per session.
5. **Make physical session directory layout the core abstraction.** Rejected: Pi JSONL files remain canonical; index annotations are the reusable primitive.
6. **Let natural-language workflows execute as TypeScript without explicit compiler/preview/validation.** Rejected by existing PAM docs and implementation.

## Tradeoffs

- Capability profiles add upfront schema/policy work, but make tool exposure auditable and testable.
- Restricting resource loaders is stricter than active-tool filtering and may require more Pi SDK integration code.
- Storing profile metadata in session-index labels is pragmatic and backwards-compatible, but less type-rich until a shared annotation type is justified.
- Compact tools reduce LLM choice complexity, but full/granular tools must remain available for advanced operation and migration.
