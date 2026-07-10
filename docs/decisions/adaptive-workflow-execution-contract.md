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
