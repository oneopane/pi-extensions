# Adaptive workflow execution contract

Date: 2026-07-10  
Status: accepted for Phase 0  
Scope: `packages/workflows` execution-request contract; no per-session enforcement in this phase

## Decision

`executionProfile` is the optional, descriptive label for orchestration intent. It is not a `LoopPolicy`, does not encode task semantics in the generic workflow runtime, and is not a model-selection table. Commands and generated workflow constants own profile definitions and role/risk classification.

A direct `agent()` call may declare this staged request shape:

```ts
{
  executionProfile?: string;
  model?: string;
  thinkingLevel?: WorkflowThinkingLevel;
}
```

The package-resolved Pi SDK is authoritative for accepted thinking levels. `packages/workflows` resolves `@earendil-works/pi-ai` and `@earendil-works/pi-coding-agent` at `0.78.0`; its exported `ThinkingLevel`/model documentation support exactly:

```text
off, minimal, low, medium, high, xhigh
```

`max` is **not** accepted in this package version. The newer global Pi documentation that lists `max` does not change this package's peer-resolved runtime contract. A dependency upgrade, resolver review, type update, and fixture update are required before `max` can become valid here.

Phase 0 validates this vocabulary and exposes it in the public workflow types. It deliberately does not claim that the current prompt-guidance path enforces model or thinking selection. Phase 1 owns resolver/session forwarding; Phase 2 owns provenance/cache observability; and Phase 4 owns durable-loop action parity.

## Request and resolution model

A request is intent; a resolution is the actual session configuration. Later phases must keep them distinct.

```ts
interface WorkflowExecutionRequest {
  executionProfile?: string;
  model?: string;
  thinkingLevel?: WorkflowThinkingLevel;
}

interface EffectiveWorkflowExecution {
  provider: string;
  model: string;
  thinkingLevel: WorkflowThinkingLevel;
}

interface WorkflowExecutionResolution {
  requested: WorkflowExecutionRequest;
  effective: EffectiveWorkflowExecution;
  selectionReason: string;
  escalationReason?: string;
}
```

The implementation must not persist hidden reasoning text in either structure. It may record non-sensitive duration, usage, and outcome data only when Pi exposes them reliably.

## Model-reference and capability rules

- `model` uses Pi CLI-compatible reference resolution: an unambiguous bare model ID or a provider/model reference, with Pi's resolver handling model IDs that contain colons.
- A model reference may include a Pi thinking suffix only when no separate `thinkingLevel` option is present. Supplying both is a structured request error rather than an implicit precedence rule.
- Phase 1 must use the workflow tool's `ModelRegistry` plus Pi's resolver. It must distinguish unknown/ambiguous model, unavailable or unauthenticated model, invalid reference, unsupported thinking level, and conflicting request errors.
- The model's `thinkingLevelMap` is authoritative for capability. Unsupported levels must fail closed; they must not be silently clamped or inherited as if the explicit request succeeded.
- Explicit fallback is not part of the Phase 0 public request shape. Until an explicit fallback rule is added, an explicit model or thinking request fails closed. Parent-session inheritance is allowed only when no explicit setting supplies that dimension.

## Precedence and ownership

Resolution follows this order for each dimension independently:

1. explicit direct-agent or durable-action override;
2. objective execution-profile mapping;
3. phase/role default;
4. workflow default;
5. parent-session configuration.

The generic runtime receives a declared request or a resolved request; it does not infer roles such as implementation, review, or repair from prompt text. Initial reusable profile mappings live in command/generated-script constants rather than `WorkflowMeta`, so this phase does not add a runtime-owned profile registry.

## Direct-agent and durable-loop compatibility

Direct agents and durable loop actions share the conceptual request and resolution contract, but their rollout is intentionally staged:

- **Phase 0:** public direct-agent options and thinking-level validation; existing scripts that omit all new fields keep their current behavior.
- **Phase 1:** resolve direct-agent requests before `createAgentSession()` and forward the effective model object and thinking level to that session.
- **Phase 2:** add requested/effective metadata to events, artifacts, display/dashboard state, summaries, and direct read-cache identity.
- **Phase 4:** add the same declared request to `AgentLoopAction`, include relevant declared/effective settings in action hashing and persistence, and define resume compatibility for legacy action records.

For a legacy persisted loop action, absent execution fields mean that it predates explicit execution selection; it must not be represented as an explicit parent-derived request. Changing an explicit model, thinking level, or execution profile must never reuse an incompatible completed action.

## Cache, observability, and errors

When enforcement exists, cache and action identity must include effective provider/model identity and effective thinking level, plus enough declared request identity to avoid misleading reuse across profile/escalation changes. `reuse: "off"` remains the safe default for changing-worktree scouting.

Events and artifacts must record requested and effective settings separately, along with a selection reason and any escalation reason. A parent model displayed before resolution must never masquerade as an overridden subagent's effective model.

Resolution failures must be structured and actionable. The required failure classes are:

- `invalid_thinking_level`;
- `invalid_model_reference`;
- `conflicting_thinking_request`;
- `unknown_model` or `ambiguous_model`;
- `model_unavailable` or `model_unauthenticated`;
- `unsupported_thinking_level`.

No failure class automatically retries with a stronger model. Only an explicit, bounded command-layer escalation rule may do that for a demonstrated semantic-quality failure.

## Compatibility fixtures

Phase 0 freezes this decision with deterministic checks for:

- every accepted `WorkflowThinkingLevel` in a runtime contract test, including `xhigh`;
- a public ambient-type fixture that rejects `max` against the package's `0.78.0` SDK contract; and
- public ambient-type and runtime coverage for legacy `agent()` calls that omit `executionProfile` and `thinkingLevel`.

These checks do not require a live model or provider credentials.

## Addendum — 2026-07-10 Phase 1 direct-session enforcement

This addendum implements the Phase 1 direct-agent boundary without changing the accepted Phase 0 vocabulary.

- A direct `model` reference is resolved against Pi's `ModelRegistry` before `createAgentSession()`. Exact provider/model references win, bare IDs must be unambiguous, and model IDs containing colons remain valid. The resolved model object, and an explicit `thinkingLevel`, are passed to that session. A model-reference thinking suffix and a separate `thinkingLevel` are a conflict; unsupported thinking levels and unauthenticated explicit models fail before launch.
- For explicit `mode: "read" | "verify" | "write"`, the mode is a complete Pi `tools` allowlist, not just a `customTools` replacement. Read permits `find`, `grep`, `ls`, and `read`; verify additionally permits `bash`; write permits `bash`, `edit`, `read`, and `write`.
- SDK-only tools required by the workflow, including `structured_output` for schema agents, are included in that allowlist. Pi's persistent allowlist filters startup and subsequently registered extension tools, so unlisted extension tools cannot widen an explicit session.
- Mode omission retains legacy Pi discovery behavior for compatibility. It is not an enforced read-only boundary.

The deterministic Phase 1 test matrix creates real in-memory Pi sessions and inspects `session.agent.state.tools`; it verifies explicit model/thinking forwarding, the read surface, schema output, and both startup and session-start dynamic extension registration. It deliberately does not require a provider call.

## Addendum — 2026-07-10 Phase 2 provenance and durable-action parity

Phase 2 records deterministic direct-agent execution provenance before cache lookup: requested `executionProfile`, model, thinking level, and mode; explicit-versus-legacy tool policy; the complete known explicit tool surface; and a tool-environment fingerprint. Direct read-cache identity includes this provenance. Once Pi constructs the session, artifacts record actual model, thinking level, and active tool names, and dashboard snapshots update model/thinking from that actual state.

Durable `AgentLoopAction` accepts the same declared `model`, `thinkingLevel`, and `executionProfile` fields. Its normalized action is persisted and hashed, so changing any of those settings or mode prevents incompatible completed-action reuse. The loop forwards explicit mode/model/thinking to the shared `WorkflowAgent` runner; therefore the same mode policy, including recursive-workflow exclusion, applies to direct and durable sessions.

Legacy action records lacking these fields remain readable as legacy records. They are not represented as explicit requests; a newly routed action with declared settings has a different hash and fails loudly instead of reusing the legacy result.

## Addendum — 2026-07-10 completed resolver and durable environment identity

The runtime now resolves each dimension independently with precedence `agent/action override → configured execution profile → workflow defaults → parent session`. Profile mappings and extension-tool catalogs are injected host configuration; workflow scripts still expose no raw tool allow/deny API, and the runtime never infers role or risk from prompt text.

A versioned conservative catalog classifies extension/custom tool names by admitted mode. Explicit surfaces contain mode built-ins, schema `structured_output`, and only available catalog entries admitted by that mode. Catalog-backed requirements fail before launch with structured `unknown_tool`, `tool_unavailable`, `tool_unclassified`, or `tool_denied_by_mode` errors. Skills remain prompt instructions and cannot add a name denied by Pi's session allowlist.

Direct agents reuse one prepared resolution for cache/artifact identity and session construction. Resolution therefore precedes artifact reservation/start, cache lookup, visible start events, and session creation. Durable actions use that same prepared object before action hashing, compatibility lookup, `action.started` persistence, callbacks, or session creation. Their persisted action and hash include selected requested/profile/default values, sorted effective explicit tools, and the catalog/policy fingerprint.

Durable action `mode` may be omitted for legacy discovery compatibility; recursive `workflow` remains denied. Existing pre-resolution completed records are readable but conflict rather than being silently reused under an unknown environment. Existing incomplete writes continue to block before environment compatibility checks. An incomplete non-write action may be retried after replacing its started record with the newly resolved identity.

## Addendum — 2026-07-10 closeout 2 source authenticity and resolver feasibility

Closeout 2 keeps explicit built-in slots source-authentic. For `read`, `verify`, and `write`, every reserved name must resolve to Pi's built-in definition; an SDK or extension definition with the same name is a mismatch, not an admissible implementation of that slot. Catalog configuration cannot grant reserved built-in names. Verification compares both active names and source metadata, while omitted mode remains legacy discovery rather than a source-authentic or non-mutating boundary.

Pi coding-agent `0.78.0` provides a deterministic source seam: public `AgentSession.getAllTools()` returns `ToolInfo` entries with `sourceInfo`, built-ins use `sourceInfo.source === "builtin"`, SDK tools use `"sdk"`, and extension tools carry their extension source. The active names remain available from `session.agent.state.tools` or `getActiveToolNames()`. Pi's registry applies same-name extension/SDK definitions after built-ins, so active-name equality alone is explicitly insufficient.

Resolution precedence is dimension-specific: agent/action override → objective profile mapping → phase/role default → workflow default → current parent session. The production host owns versioned profile mappings and rejects every explicit unknown profile. The generic resolver receives those mappings and layers but never infers role or risk from prompt text. Parent inheritance uses the current parent model and current parent thinking level. Pi-compatible resolver outcomes map to stable workflow errors for invalid, unknown, ambiguous, unavailable, unauthenticated, suffix-conflicting, and unsupported requests. Actual child model, thinking, active tool names, and active tool sources must equal the resolved selection; Pi fallback or thinking clamp is a structured failure rather than effective success.

One additive requested/selected/effective provenance schema must flow through direct and durable events, failures, full artifacts, compact summaries, display/dashboard state, cache/action identity, and persisted durable records. Effective values remain unresolved until actual-session verification; parent/requested values never masquerade as child actuality. Hidden reasoning is not persisted, and source-policy fingerprints do not claim byte-level same-name implementation identity.

Durable execution requires the exact direct resolver and source-aware session verifier before hashing, compatibility lookup, persistence, callbacks, or session creation. There is no production provenance-only fallback. Completed pre-resolution records remain readable but cannot be reused under an unknown execution environment; incomplete writes remain blocked, while incomplete non-write replacement occurs only after successful shared preflight.

Packaged lifecycle prompts are self-contained, keep read research independent of implementation write mode, and generate separate mechanical-validation and semantic-review work. Repair is bounded to one ordinary repair and at most one explicitly justified semantic repair; auth, dependency, network, ownership, tool-resolution, and test-infrastructure failures stop. Workflow scripts gain no raw-tool API, nested `workflow`, skill-granted authority, or sandbox/non-mutation guarantee; `verify` includes Bash and may mutate, and tool allowlisting is not filesystem/process confinement. Deterministic in-memory Pi sessions—not helper-only assertions or live provider calls—are authoritative for actual model, thinking, active names, and source identity.

The package-resolved `0.78.0` runtime does **not**, however, publicly export the CLI resolver named by the closeout plan. `dist/core/model-resolver.js` implements `resolveCliModel`, but the package root exports neither it nor a model-resolver subpath, and the package `exports` map rejects the deep import with `ERR_PACKAGE_PATH_NOT_EXPORTED`. The package-resolved `docs/sdk.md` also does not document that export; newer global documentation does. The user therefore approved a coordinated Phase 1 upgrade of the workflow package's Pi peer/dev dependency family to `0.80.6`, whose package root publicly exports `resolveCliModel`. The upgrade must receive its own compatibility validation; the workflow script contract remains the explicit six levels `off | minimal | low | medium | high | xhigh` unless a separate reviewed decision changes it. Deep-importing package internals and retaining the custom parser remain unacceptable closure evidence.
