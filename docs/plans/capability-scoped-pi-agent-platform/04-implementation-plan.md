# 04 — Atomic implementation plan

This plan is for future coding agents. It is dependency-aware and keeps package boundaries explicit.

## Phase 0 — Ratify docs and baseline

### Step 0.1 — Confirm RFC scope and target directory

- Verify this RFC remains in repo-root `docs/plans/capability-scoped-pi-agent-platform/`.
- Re-read:
  - `packages/pam/docs/plans/pam-pi-subagents-upgrade/index.md`
  - `docs/plans/shared-pi-session-index/design.md`
  - `docs/plans/prompt-workbench-codex-structured-output-adapters/design.md`
- Acceptance: implementation agents can explain how this umbrella plan references, not replaces, those sub-plans.

### Step 0.2 — Snapshot current tests/status

- Run or record why not run:
  - `bun run typecheck:shared`
  - `bun run typecheck:pam`
  - `bun run typecheck:prompt-workbench`
  - targeted tests for touched packages.
- Acceptance: baseline failures are documented before code changes.

## Phase 1 — Shared capability annotation convention

### Step 1.1 — Document v1 session capability label convention

Package: `packages/shared` docs/comments only.

Execution:

- Add a short doc/comment near `packages/shared/src/pi/session-index/types.ts` or `packages/shared/README.md` explaining recommended labels:
  - `profileId`
  - `profileVersion`
  - `toolSurface`
  - `policyId`
  - `availableToolsHash`
  - `extensionProfileId`
- Do not change the record schema unless necessary.

Verification:

- `bun run typecheck:shared`
- No consumer changes required.

### Step 1.2 — Add shared helper only if label construction duplicates

Package: `packages/shared`.

Execution:

- If PAM/Hunkdiff need repeated logic, add helper functions such as:
  - `buildPiSessionCapabilityLabels(input)`
  - `mergePiSessionCapabilityLabels(existing, next)`
- Candidate path: `packages/shared/src/pi/session-index/capability-profile.ts`.
- Export through `packages/shared/src/pi/session-index/index.ts`.

Verification:

- `packages/shared/test/pi-session-index.test.ts` or new focused helper tests.
- `bun run typecheck:shared`.

## Phase 2 — PAM capability profile model

### Step 2.1 — Add PAM internal profile types

Package: `packages/pam`.

Execution:

- Create `packages/pam/src/core/sessionProfiles/types.ts`.
- Define internal types:
  - `SessionCapabilityProfile`
  - `ResolvedSessionCapabilityProfile`
  - `SessionToolEnvelope`
  - `SessionExtensionEnvelope`
  - `SessionProfileDiagnostic`
- Include fields for profile ID, purpose, policy defaults, built-in tools, PAM custom tools, extension allowlist, model defaults, mutation posture, and index labels.

Verification:

- Type import smoke test.
- `bun run typecheck:pam`.

### Step 2.2 — Add built-in PAM profiles

Package: `packages/pam`.

Execution:

- Create `packages/pam/src/core/sessionProfiles/builtin.ts`.
- Add initial profiles:
  - `pam-coordinator.v1`
  - `pam-worker-readonly.v1`
  - `pam-worker-edit.v1`
  - `pam-worker-shell.v1`
  - `pam-reviewer.v1`
  - `prompt-authoring.v1` if PAM launches it;
  - `e2e-dummy-model.v1` for tests.
- Keep profiles small and explicit.

Verification:

- Unit test expected tool/extension defaults.

### Step 2.3 — Resolve profile + policy + request into one launch envelope

Package: `packages/pam`.

Execution:

- Create `packages/pam/src/core/sessionProfiles/resolve.ts`.
- Merge order:
  1. built-in profile defaults;
  2. typed agent defaults / `AgentRecord.profile`;
  3. typed policy defaults from `compileEffectivePolicy()`;
  4. explicit request policy/profile override;
  5. safety clamps such as read-only.
- Reuse `ExecutionPolicy.tools`, `toolAllowlist`, `extensions`, and `extensionAllowlist`.
- Return diagnostics for impossible combinations.

Verification:

- Tests for read-only, edit, shell, reviewer, and unknown profile.

### Step 2.4 — Convert resolved profile to Pi SDK launch args

Package: `packages/pam`.

Execution:

- Create `packages/pam/src/core/sessionProfiles/piSdk.ts`.
- Produce:
  - `tools` array for selected built-ins/custom/extension tool names;
  - `customTools` selection inputs for PAM-specific custom tools;
  - resource-loader configuration for extension allowlist/none/normal;
  - model/thinking defaults when profile supplies them;
  - session-index labels.
- Do not instantiate unrelated product extensions for worker profiles.

Verification:

- Unit tests assert exact `tools` arrays and extension loader decisions.

### Step 2.5 — Verify active tools after session creation

Package: `packages/pam`.

Execution:

- Create `packages/pam/src/core/sessionProfiles/verify.ts`.
- Compare expected tool names to actual SDK/agent tool names when available (`session.agent.state.tools` or equivalent).
- Emit diagnostics for missing/unexpected tools.
- Treat unexpected mutating/orchestration tools as error for worker profiles.

Verification:

- Fake session tests with missing and extra tools.

## Phase 3 — PAM SDK dispatch integration

### Step 3.1 — Thread profile resolution into `runModelExecutor()`

Package: `packages/pam`.

Execution:

- Edit `packages/pam/src/core/runtime/modelExecutor.ts`.
- Resolve a session capability profile before `dispatchTaskWithSdk()`.
- Include resolved profile in dispatch request or a new dispatch option.
- Keep existing dry-run behavior.

Verification:

- Existing `facade-run`, typed run, and fake SDK tests continue passing.

### Step 3.2 — Apply profile in `dispatchTaskWithSdk()`

Package: `packages/pam`.

Execution:

- Edit `packages/pam/src/sdkDispatch.ts`.
- Replace direct `createSdkTools()`/`customToolNames()` usage with profile-derived envelope while preserving existing behavior for default profiles.
- Pass restricted `resourceLoader` when profile extension mode is `none` or `allowlist`.
- Keep `PAM_FINAL_OUTPUT_TOOL` available only when structured output is configured and profile permits it.

Verification:

- Fake SDK dispatch tests for each profile.
- Test that worker-readonly does not expose `bash`, `edit`, `write`, or PAM orchestration tools.

### Step 3.3 — Register session index metadata with profile labels

Package: `packages/pam`.

Execution:

- Edit `registerPamSdkSession()` in `packages/pam/src/sdkDispatch.ts`.
- Add profile labels and links:
  - `profileId`
  - `toolSurface`
  - `policyId`
  - `availableToolsHash`
  - run/task/invocation/agent IDs.
- Preserve current labels for compatibility.

Verification:

- Shared index test or PAM fake dispatch test asserts label presence.

### Step 3.4 — Persist profile in PAM runtime records/manifests

Package: `packages/pam`.

Execution:

- Edit runtime types only if needed:
  - `AgentSessionRef.index` may already carry session index summary;
  - `AgentRecord.profile` already exists;
  - manifest snapshot can carry profile details without a schema-breaking field.
- Update manifest generation to record:
  - profile ID/version;
  - expected tools/custom tools;
  - extension mode/allowlist;
  - actual active-tool verification result;
  - session-index record summary.

Verification:

- Manifest tests and snapshot assertions.

### Step 3.5 — Enforce profile at tool-call gate

Package: `packages/pam`.

Execution:

- Ensure global `tool_call` hook and runtime policy gate know the effective profile/tool envelope.
- Block any mutating/orchestration tool not permitted by the active profile.
- Record policy decision with profile ID.

Verification:

- Policy tests for unexpected tool call in worker-readonly/session profiles.

## Phase 4 — Compact API/profile UX

### Step 4.1 — Update compact tools to surface profile refs

Package: `packages/pam`.

Execution:

- `pam_run`: optional profile override only if clearly needed.
- `pam_flow`: allow per-step policy/profile only after core profile resolution is stable.
- `pam_jobs`: include session/profile/index details in `details`, compact text remains concise.
- `pam_doctor`: add profile scope or include profile checks in `runtime`/`sessions`.

Verification:

- Existing facade tests updated with non-breaking detail assertions.

### Step 4.2 — Add PAM Doctor profile diagnostics

Package: `packages/pam`.

Execution:

- Add checks:
  - profile exists;
  - policy/profile tools agree;
  - extension allowlist is applied;
  - session index is writable;
  - last PAM-created session has expected profile labels;
  - manifests record profile/tool envelope.

Verification:

- `packages/pam/test/session-profile-doctor.test.ts`.

### Step 4.3 — Update PAM skill/docs guidance

Package: `packages/pam` docs/resources.

Execution:

- Update `packages/pam/resources/skills/pam-orchestration/SKILL.md`.
- Update `packages/pam/docs/compact-llm-api.md` after behavior lands.
- State that compact/coordinator tools are for parent sessions and child sessions receive narrower tools.

Verification:

- Resource discovery tests.

## Phase 5 — Prompt Workbench explicit PAM export

### Step 5.1 — Define export payload shape

Packages: `packages/shared` if cross-package, otherwise `packages/prompt-workbench`.

Execution:

- Prefer a small data shape that references `PromptArtifact` and intended PAM target:
  - prompt draft;
  - agent draft spec;
  - workflow draft spec;
  - run attachment/context.
- Do not call PAM internals from shared.

Verification:

- Pure serialization tests.

### Step 5.2 — Implement Prompt Workbench export/materialization command

Package: `packages/prompt-workbench`.

Execution:

- Add explicit user command/tool only if product UX requires it.
- Produce artifact/draft payload and instructions for PAM import/approval.
- Do not auto-approve or auto-execute.

Verification:

- Tests that missing approval never activates a PAM revision.

### Step 5.3 — Add PAM import/draft endpoint if needed

Package: `packages/pam`.

Execution:

- Use existing `pam_registry_compact` or add an explicit draft action.
- Persist draft through PAM `agentEvolution`/registry lifecycle.
- Record source artifact refs and Prompt Workbench manifest refs.

Verification:

- Draft created with status `draft`; approval required.

## Phase 6 — Hunkdiff session-index alignment

### Step 6.1 — Add optional session-index annotation on Hunk tool use

Package: `packages/hunkdiff`.

Execution:

- In Hunk Pi extension execute path, register/annotate current Pi session using `ctx.sessionManager.getSessionFile()` when available.
- Labels:
  - `hunkSessionId` when known;
  - `repo`;
  - `hunkTool`;
  - `profileId: pam-reviewer.v1` when invoked in a PAM reviewer session.

Verification:

- Mock extension context test.

### Step 6.2 — Link Hunk annotations to PAM runs when available

Package: `packages/hunkdiff` or PAM caller.

Execution:

- If PAM invokes Hunk tools, PAM should attach run/task/invocation labels.
- Hunkdiff should not import PAM runtime unless a deliberate integration package is introduced.

Verification:

- Session index records queryable by `namespace`, `purpose`, and labels.

## Phase 7 — Deterministic testing/e2e

### Step 7.1 — Add Dummy Model rules for capability profiles

Package: `packages/dummy-model`.

Execution:

- Fixtures that attempt allowed and forbidden tool calls.
- Fixtures for final structured output and missing final tool repair.

Verification:

- `bun run test:dummy-model`.

### Step 7.2 — Add PAM capability profile e2e with fake SDK/dummy model

Package: `packages/pam` and root scripts if needed.

Execution:

- Test coordinator profile can call compact tools.
- Test readonly worker cannot call mutating tools.
- Test reviewer profile can use Hunk tools only when extension allowlist includes Hunkdiff.
- Test session index gets correct metadata.

Verification:

- `PAM_FAKE_SDK_DISPATCH=1 bun test packages/pam/test/session-profile-*.test.ts`
- Dummy model SDK integration where feasible.

## Phase 8 — Rollout and cleanup

### Step 8.1 — Default to compatibility mode

- Keep `PAM_TOOL_SURFACE=both` by default during rollout.
- Default child sessions to conservative profiles.
- Full/granular parent sessions remain operator-controlled.

### Step 8.2 — Deprecate broad child-session defaults

- Update docs and skill guidance.
- Add warnings when child profiles use `full-local` or unrestricted extensions.

### Step 8.3 — Final validation

Run focused checks:

```bash
bun run typecheck:shared
bun run typecheck:pam
bun run typecheck:prompt-workbench
bun run typecheck:hunkdiff
bun run test:shared
bun run test:pam
bun run test:prompt-workbench
bun run test:hunkdiff
bun run test:dummy-model
```

Record any unrelated failures with exact command/output.

## Implementation agent checklist

Before each coding PR/change:

- [ ] Identify package boundary touched.
- [ ] Confirm no shared module imports PAM/Product packages.
- [ ] Add or update tests in the same package.
- [ ] If changing tool exposure, add a negative test for forbidden tools.
- [ ] If changing session launch, assert session-index registration metadata.
- [ ] If changing Prompt Workbench → PAM flow, assert draft/approval boundary.
- [ ] If changing structured-output adapters, keep provider behavior under `packages/shared/src/structured-output/adapters/`.
- [ ] Update docs/skills only after behavior exists.
- [ ] Run targeted typecheck/test commands and document results.
