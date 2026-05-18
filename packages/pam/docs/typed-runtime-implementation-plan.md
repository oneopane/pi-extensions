# PAM typed runtime implementation plan

This plan implements the design in `agent/extensions/pam/docs/typed-runtime-design.md`.

## Ground rules

- Implement the updated design completely, not a partial compatibility shim.
- Keep PAM core role-neutral. Remove hardcoded roles from core.
- Do not add Markdown agent support.
- Do not add first-class generated prompt fragments.
- Use explicit agent creation/evolution (`create_agent`, `edit_agent`) instead of generated prompt fragments.
- Treat TypeScript agents as trusted local code.
- After every phase:
  1. run validation,
  2. fix failures,
  3. re-run validation,
  4. commit the successfully validated phase with Jujutsu before starting the next phase.
- Use non-interactive Jujutsu only, e.g. `jj status`, `jj diff`, `jj commit -m "..." <filesets...>`.

## Phase 0 — Baseline audit and safety setup

### Goals

- Establish current behavior and tests before refactoring.
- Identify the exact extension entry points, service boundaries, and test commands.
- Confirm Pi SDK APIs used by PAM.

### Work

- Inspect current PAM files:
  - `agent/extensions/pam/index.ts`
  - `agent/extensions/pam/src/types.ts`
  - `agent/extensions/pam/src/store.ts`
  - `agent/extensions/pam/src/services/dispatch.ts`
  - `agent/extensions/pam/src/sdkDispatch.ts`
  - `agent/extensions/pam/src/piAdapter.ts`
  - `agent/extensions/pam/src/policy.ts`
- Identify package scripts in `agent/extensions/pam/package.json`.
- Record a short implementation baseline note if useful.

### Validation

- Run the existing PAM test/typecheck/build commands available in `package.json`.
- If no test command exists, run at least TypeScript/package validation available to the repo.
- Run `jj diff` and confirm no unintended implementation changes in this phase unless documentation/baseline notes were intentionally added.

### Commit

```bash
jj commit -m "docs(pam): add typed runtime implementation baseline" <filesets>
```

Only commit if this phase created or changed files.

---

## Phase 1 — Typed SDK foundation and schema normalization

### Goals

- Add the SDK-facing definitions needed by the new runtime.
- Introduce typed agent, composite agent, policy, and prompt definition shapes.
- Establish schema normalization for Zod-style SDK ergonomics and JSON Schema/TypeBox interop.

### Work

- Add SDK/runtime modules under `agent/extensions/pam/src/` as appropriate, for example:
  - `sdk/define.ts`
  - `sdk/schema.ts`
  - `sdk/prompt.ts`
  - `sdk/policy.ts`
  - `sdk/types.ts`
- Implement:
  - `defineAgent`
  - `defineCompositeAgent`
  - `definePolicy`
  - `definePrompt`
- Require default-export-compatible definition objects for registry loading.
- Add runtime validation for definition shape.
- Decide and implement schema normalization:
  - expose Zod-like ergonomics if practical,
  - normalize to JSON Schema for tool schemas and validation,
  - keep TypeBox compatibility where current Pi extension tooling requires it.

### Validation

- Add focused unit tests for definition validation and schema normalization.
- Run typecheck/build/test.
- Verify no hardcoded role behavior is introduced.

### Commit

```bash
jj commit -m "feat(pam): add typed SDK definition foundation" <filesets>
```

---

## Phase 2 — Registry, trusted TypeScript loading, and agent revisions

### Goals

- Load typed TypeScript agents/prompts/policies from global and project PAM directories.
- Track immutable agent revisions and trust origin.
- Add approval lifecycle metadata.

### Work

- Implement registry discovery for:
  - `.pi/pam/agents/*.ts`
  - `.pi/pam/prompts/*.ts`
  - `.pi/pam/policies/*.ts`
  - `~/.pi/agent/pam/agents/*.ts`
  - `~/.pi/agent/pam/prompts/*.ts`
  - `~/.pi/agent/pam/policies/*.ts`
- Implement trusted local dynamic import with cache busting.
- Require default exports initially.
- Add agent revision records with:
  - `agentId`
  - `revisionId`
  - `previousRevisionId`
  - `status: draft | approved | active | archived`
  - `persistence: ephemeral | saved`
  - `trustOrigin: human-authored | agent-created | imported | project-local`
  - `mode: create | revise | supersede | split`
  - `supersedes`
  - `splitFrom`
  - `createdByInvocationId`
  - `createdByAgentId`
  - `sourcePath`
  - `sourceHash`
  - `rationale`
  - `labels`
  - `createdAt`
- Add registry APIs/services:
  - reload
  - list/show agents
  - list/show prompts
  - list/show policies
  - validate definition
  - approve revision
- Add store schema changes and migrations if needed.

### Validation

- Add tests for registry discovery, default export validation, trust origin assignment, and revision status transitions.
- Test loading from temp project/global directories.
- Run typecheck/build/test.
- Inspect `jj diff` for schema migration safety.

### Commit

```bash
jj commit -m "feat(pam): add typed registry and agent revisions" <filesets>
```

---

## Phase 3 — Invocation manifest snapshots

### Goals

- Persist a complete invocation manifest for every invocation.
- Upgrade prompt snapshots into a broader reproducibility record.

### Work

- Add invocation manifest type and persistence directory.
- Persist:
  - `invocationId`
  - `agentId`
  - `revisionId`
  - `agentDefinitionHash`
  - rendered system prompt path/hash
  - rendered task prompt path/hash
  - prompt fragment refs/hashes
  - available tools
  - tool schemas hash
  - tool prompt snippets hash
  - policy id/hash
  - rendered policy config
  - model config/provider/id
  - input hash
  - created timestamp
- Ensure manifests are linked from invocation records and reports.
- Preserve existing redaction/sensitive-output practices.

### Validation

- Add tests that an invocation produces a manifest.
- Verify manifest hashes match persisted prompt snapshots.
- Verify tool/policy/model config is included.
- Run typecheck/build/test.

### Commit

```bash
jj commit -m "feat(pam): persist invocation manifests" <filesets>
```

---

## Phase 4 — Policy/capability enforcement

### Goals

- Make policies first-class and enforceable.
- Separate agent defaults from invocation policy.

### Work

- Implement policy resolution:
  - agent default policy
  - invocation override policy
  - runtime limits
- Implement named policy support:
  - `no-tools`
  - `read-only`
  - `repo-edit`
  - `shell-limited`
  - `full-local`
- Ensure resolved policy affects Pi `createAgentSession` tool configuration, not just metadata.
- Preserve/extend catastrophic policy gates:
  - broad recursive delete blocks
  - `.env`/secret file write blocks
- Add rendered policy config to invocation manifests.

### Validation

- Tests prove read-only policy exposes only read tools.
- Tests prove repo-edit exposes edit/write but not shell if configured that way.
- Tests prove blocked tool policies produce durable blocked/failed records.
- Run typecheck/build/test.

### Commit

```bash
jj commit -m "feat(pam): enforce typed invocation policies" <filesets>
```

---

## Phase 5 — Structured output runtime

### Goals

- Typed agents return typed structured output from the beginning.
- Use terminating final-output tool injection.

### Work

- Inject a `pam_final_output` custom tool per typed model-backed call.
- Convert agent output schema to the tool parameter schema.
- Capture terminating tool `details` as typed output.
- Validate output schema.
- Add one repair attempt for invalid/missing output.
- Persist structured output and validation failures.
- Add failure taxonomy:
  - `model_never_called_final_tool`
  - `tool_payload_schema_invalid`
  - `tool_payload_semantically_invalid`
  - `tool_call_interrupted`
  - `multiple_final_outputs`
  - `text_after_final_output`
  - `repair_attempt_failed`
  - `timeout_before_final_output`

### Validation

- Tests for successful final output capture.
- Tests for missing final tool failure.
- Tests for schema-invalid payload and repair path.
- Run typecheck/build/test.

### Commit

```bash
jj commit -m "feat(pam): add typed structured output runtime" <filesets>
```

---

## Phase 6 — Flow execution objects and `flow.call`

### Goals

- Add public execution objects and event streaming.
- Implement narrow `flow.call` with advanced builder methods.

### Work

- Implement `createFlow` / `flow` runtime.
- Implement:
  - `flow.call(agentId, input)`
  - `.withPolicy(...)`
  - `.withArtifacts(...)`
  - `.timeout(...)`
  - `.retry(...)`
  - `.fallback(...)`
  - `.run()`
  - `.start()`
  - `exec.events`
  - `exec.result`
  - `exec.cancel()`
- Define best-effort cancellation:
  - abort active Pi prompt if possible
  - mark active invocation cancelled
  - prevent future child invocations
  - preserve completed child invocations
  - do not promise side-effect rollback
- Ensure every call creates durable invocation/run/task records and manifest links.

### Validation

- Tests for sync sugar and builder path.
- Tests for `.start()` event emission and final result.
- Tests for best-effort cancellation state transitions.
- Tests for retry/fallback result semantics.
- Run typecheck/build/test.

### Commit

```bash
jj commit -m "feat(pam): add flow call execution objects" <filesets>
```

---

## Phase 7 — Flow chain, parallel, loop, thread, and fork

### Goals

- Implement native composition/agent algebra.
- Make context/session continuity native through `flow`, `thread`, and `fork`.

### Work

- Implement builder-style chain:
  - `flow.chain().step(...).step(...).run()`
- Implement parallel modes:
  - `all`
  - `settled`
  - `race`
  - `quorum`
- Implement loop:
  - max iterations
  - history
  - last result
  - `succeeded | exhausted | failed | blocked`
- Implement `flow.thread(name)` for explicit continuity.
- Implement `flow.forkFrom(resultOrInvocation)` for explicit branching.
- Ensure default calls are isolated child invocations that hand off typed state, not implicit session reuse.
- Persist flow graph snapshots and child invocation edges.

### Validation

- Tests for chain typing/runtime order.
- Tests for parallel partial failure and settled results.
- Tests for loop exhaustion/success.
- Tests for thread/fork metadata and session refs.
- Run typecheck/build/test.

### Commit

```bash
jj commit -m "feat(pam): add flow composition algebra" <filesets>
```

---

## Phase 8 — Composite agents as first-class agents

### Goals

- Implement `defineCompositeAgent` execution as first-class agent invocation.
- Ensure composite invocations have the same revision/hash/policy/manifest treatment as normal agents.

### Work

- Wire composite agent executor into registry/runtime.
- Composite invocation records should include:
  - `compositeAgentRevision`
  - `childInvocationIds`
  - `flowGraph`
  - final typed output
- Ensure composite outputs are schema-validated.
- Ensure composite failures and cancellations are durable.
- Ensure composite agents do not require model-backed prompt execution unless they call model-backed child agents.

### Validation

- Tests for composite agent invocation.
- Tests for child invocation graph persistence.
- Tests for final output validation.
- Tests for cancellation preventing future child calls.
- Run typecheck/build/test.

### Commit

```bash
jj commit -m "feat(pam): execute composite agents as first-class agents" <filesets>
```

---

## Phase 9 — Agent creation and evolution tools

### Goals

- Add explicit `create_agent`, `edit_agent`, and `approve_agent_revision` tools/services.
- Support meta-agent-driven agent creation without generated prompt fragments.

### Work

- Implement `pam_create_agent` / service.
- Implement `pam_edit_agent` / service.
- Implement `pam_approve_agent_revision` / service.
- Support:
  - ephemeral vs saved persistence
  - draft/approved/active/archived status
  - trust origin
  - revise/supersede/split modes
  - source hash and rationale
- Ensure agent-created definitions default to draft until approved.
- Add example/convention `agent-designer` if appropriate.

### Validation

- Tests for create/edit approval lifecycle.
- Tests for ephemeral and saved revision persistence.
- Tests that draft agent execution is blocked unless approved/explicitly allowed.
- Run typecheck/build/test.

### Commit

```bash
jj commit -m "feat(pam): add agent creation and evolution tools" <filesets>
```

---

## Phase 10 — Public extension tools and compatibility cleanup

### Goals

- Expose the new role-neutral tool surface.
- Deprecate or remove opinionated workflow tools from core.

### Work

- Add/revise tools:
  - `pam_registry`
  - `pam_reload_registry`
  - `pam_list_agents`
  - `pam_show_agent`
  - `pam_list_prompts`
  - `pam_show_prompt`
  - `pam_list_policies`
  - `pam_show_policy`
  - `pam_create_agent`
  - `pam_edit_agent`
  - `pam_approve_agent_revision`
  - `pam_run_composite`
- Remove `KNOWN_AGENT_ROLES` behavior.
- Deprecate/remove `pam_validate_work` from core.
- Keep `pam_chain_agents` / `pam_run_parallel` only as compatibility wrappers if absolutely necessary; otherwise replace guidance with SDK flow examples.
- Ensure no Markdown agent support is introduced.
- Ensure no `prompt.generate` API is introduced.
- Keep true background APIs internal/experimental only.

### Validation

- Tests for new tools.
- Tests proving unknown agent behavior fails clearly without known-role auto-creation.
- Tests proving no Markdown registry support.
- Run typecheck/build/test.
- Run a smoke test with Pi SDK dispatch if feasible.

### Commit

```bash
jj commit -m "feat(pam): expose typed runtime tools and remove role assumptions" <filesets>
```

---

## Phase 11 — Documentation, examples, and final migration validation

### Goals

- Document the final implemented design and migration story.
- Add examples for users and future agents.

### Work

- Update PAM README/docs.
- Add examples for:
  - typed agent
  - policy
  - composite agent
  - flow chain/parallel/loop
  - thread/fork
  - create/edit/approve agent lifecycle
- Document trusted code boundary.
- Document cancellation semantics.
- Document invocation manifests.
- Document that generated prompt fragments and Markdown agents are intentionally excluded.

### Validation

- Run all tests/typecheck/build.
- Run docs/examples validation where possible.
- Inspect final `jj diff`.
- Verify the design invariants in `typed-runtime-design.md` are satisfied or explicitly noted with TODOs only where future async/background implementation is intentionally experimental/internal.

### Commit

```bash
jj commit -m "docs(pam): document typed runtime and flow SDK" <filesets>
```

---

## Completion criteria

The implementation is complete when:

- Hardcoded core roles are removed.
- `pam_validate_work` is removed/deprecated as core behavior.
- Typed TS agents load from registry paths.
- Composite agents are first-class agents.
- Invocation manifests are persisted for every invocation.
- Policy affects actual Pi tool/session configuration.
- Structured output is captured through terminating tool calls.
- Flow call/chain/parallel/loop/thread/fork are implemented.
- Execution objects expose events/result/cancel.
- Agent create/edit/approve lifecycle works.
- No Markdown agent support exists.
- No generated prompt fragment API exists.
- Stable background APIs are not exposed before implementation.
- Every phase has been validated and committed with Jujutsu.
