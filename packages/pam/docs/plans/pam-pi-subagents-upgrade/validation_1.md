## Remediation plan for PAM pi-subagents upgrade validation

### Step 1 — Add compact API contract/parity tests

**Original doc links**
- `docs/plans/pam-pi-subagents-upgrade/design.md` §4.1–4.6, §5, §11
- `docs/plans/pam-pi-subagents-upgrade/plan.md` Steps 2, 19, 20, 28

**Description**  
Add tests that encode the planned compact schemas and registered tool names so later fixes are measurable.

**Execution**
- Read:
  - `docs/plans/pam-pi-subagents-upgrade/design.md`
  - `docs/plans/pam-pi-subagents-upgrade/plan.md`
  - `src/facade/schemas.ts`
  - `src/facade/types.ts`
  - `src/facade/registerFacadeTools.ts`
- Write/edit:
  - `test/compact-api-contract.test.ts`

**Acceptance criteria**
- Test asserts compact tools include:
  - `pam_run`
  - `pam_jobs`
  - `pam_flow`
  - `pam_registry_compact`
  - `pam_doctor`
  - `pam_artifacts`
- Test asserts `pam_doctor` accepts planned scopes.
- Test asserts `pam_artifacts` schema actions match implementation.
- Initial test may fail, documenting current drift.

---

### Step 2 — Align `pam_doctor` schema/types with design

**Original doc links**
- `design.md` §4.5, §11
- `plan.md` Steps 16, 19

**Description**  
Make public doctor params match the planned API.

**Execution**
- Read:
  - `src/facade/schemas.ts`
  - `src/facade/types.ts`
  - `src/doctor/types.ts`
- Edit:
  - `src/facade/schemas.ts`
  - `src/facade/types.ts`

**Required contract**
```ts
scope?: "all" | "registry" | "agent" | "workflow" | "policy" |
  "storage" | "runtime" | "daemon" | "sessions" |
  "artifacts" | "audit" | "ui";
id?: string;
fix?: "none" | "safe";
format?: "summary" | "detailed" | "json";
```

**Acceptance criteria**
- `bun test test/compact-api-contract.test.ts` passes doctor schema assertions.
- No schema exposes unsupported `setup`, `agents`, or `workflows` unless mapped as aliases internally.

---

### Step 3 — Normalize doctor facade input and output formatting

**Original doc links**
- `design.md` §4.5, §11
- `plan.md` Step 19

**Description**  
Ensure `pam_doctor` tool honors `scope`, `id`, `fix`, and `format` params consistently.

**Execution**
- Read:
  - `src/facade/registerFacadeTools.ts`
  - `src/doctor/index.ts`
  - `src/doctor/types.ts`
- Edit:
  - `src/facade/registerFacadeTools.ts`
  - optionally `src/doctor/index.ts`

**Acceptance criteria**
- `pam_doctor({ scope: "agent" })` works.
- `pam_doctor({ scope: "workflow" })` works.
- `format: "json"` returns JSON text plus structured details.
- `format: "summary"` is concise.
- Unknown scopes fail clearly.
- Tests added/updated in:
  - `test/doctor-framework.test.ts`
  - `test/compact-api-contract.test.ts`

---

### Step 4 — Replace doctor placeholders with explicit scoped reports

**Original doc links**
- `design.md` §11
- `plan.md` Steps 16–19

**Description**  
Avoid pretending placeholder scopes are complete. Each planned scope should return at least concrete readiness checks or an explicit “not available / no context” diagnostic.

**Execution**
- Read:
  - `src/doctor/index.ts`
  - `src/doctor/runtimeDoctor.ts`
  - `src/doctor/storageDoctor.ts`
- Write/edit:
  - `src/doctor/workflowDoctor.ts`
  - `src/doctor/daemonDoctor.ts`
  - `src/doctor/sessionDoctor.ts`
  - `src/doctor/artifactDoctor.ts`
  - `src/doctor/auditDoctor.ts`
  - `src/doctor/uiDoctor.ts`
  - `src/doctor/index.ts`

**Acceptance criteria**
- `runPamDoctor(ctx, "all")` includes non-placeholder items for all planned scopes.
- Each item has:
  - `id`
  - `severity`
  - `title`
  - `detail`
  - optional `recommendedFix`
- `bun test test/doctor-*.test.ts` passes.

---

### Step 5 — Align `pam_artifacts` schema/types with implemented actions

**Original doc links**
- `design.md` §4.6, §10
- `plan.md` Step 20

**Description**  
Remove unsupported public artifact actions or implement them in later steps.

**Execution**
- Read:
  - `src/facade/schemas.ts`
  - `src/facade/types.ts`
  - `src/facade/artifactsFacade.ts`
- Edit:
  - `src/facade/schemas.ts`
  - `src/facade/types.ts`

**Required actions**
```ts
"read-ref" | "validate-ref" | "query-artifact" |
"audit" | "schema-validate" |
"session-search" | "session-excerpt"
```

**Acceptance criteria**
- Schema does not expose unsupported `query`, `link`, or `excerpt`.
- Type union matches schema.
- `test/compact-api-contract.test.ts` passes artifact action assertions.

---

### Step 6 — Implement `pam_artifacts action=query-artifact`

**Original doc links**
- `design.md` §4.6
- `plan.md` Step 20

**Description**  
Add the missing planned artifact query action.

**Execution**
- Read:
  - `src/structuredRefs.ts`
  - `src/facade/artifactsFacade.ts`
  - `test/facade-artifacts.test.ts`
- Edit:
  - `src/facade/artifactsFacade.ts`
  - `test/facade-artifacts.test.ts`

**Acceptance criteria**
- `pamArtifactsFacadeService(ctx, { action: "query-artifact", artifact, id })` queries structured artifact records.
- Invalid/missing IDs return bounded structured failure, not an unhandled throw.
- `bun test test/facade-artifacts.test.ts` passes.

---

### Step 7 — Add natural workflow compiler adapter boundary

**Original doc links**
- `design.md` §6.3
- `plan.md` Step 12

**Description**  
Replace passthrough default behavior with an explicit compiler adapter interface.

**Execution**
- Read:
  - `src/workflows/naturalCompiler.ts`
  - `src/workflows/prompts.ts`
  - `src/sdkDispatch.ts`
- Edit:
  - `src/workflows/naturalCompiler.ts`
- Add/update tests:
  - `test/workflow-natural-compiler.test.ts`

**Acceptance criteria**
- Without mock/env/model adapter, natural compilation returns a clear “compiler unavailable” diagnostic instead of treating natural text as TypeScript.
- Existing mocked compiler tests still pass.
- No natural-language request silently becomes invalid TypeScript passthrough.

---

### Step 8 — Wire natural compiler to real model/SDK dispatch path

**Original doc links**
- `design.md` §6.3
- `plan.md` Step 12

**Description**  
Make `pam_flow mode=natural` actually ask a model/compiler service when available.

**Execution**
- Read:
  - `src/sdkDispatch.ts`
  - `src/services/context.ts`
  - `src/workflows/naturalCompiler.ts`
- Edit:
  - `src/workflows/naturalCompiler.ts`
  - possibly `src/services/context.ts`

**Acceptance criteria**
- Compiler can be injected for tests.
- Runtime uses available SDK/model completion path when configured.
- Failure mode is explicit and actionable.
- `bun test test/workflow-natural-compiler.test.ts test/facade-flow.test.ts` passes.

---

### Step 9 — Enforce natural preview-before-run behavior

**Original doc links**
- `design.md` §4.2, §6.3
- `plan.md` Step 13

**Description**  
For natural workflows, prevent accidental run when compilation has not been previewed or explicitly confirmed.

**Execution**
- Read:
  - `src/facade/flowFacade.ts`
  - `src/workflows/naturalCompiler.ts`
- Edit:
  - `src/facade/flowFacade.ts`
  - tests in `test/facade-flow.test.ts`

**Acceptance criteria**
- `mode: "natural", action: "preview"` compiles and validates.
- `mode: "natural", action: "run"` requires either explicit approval flag or a validated source hash/preview marker.
- Natural run failure explains how to preview first.

---

### Step 10 — Harden TypeScript workflow validator

**Original doc links**
- `design.md` §6.2
- `plan.md` Step 9

**Description**  
Close obvious escapes in the generated TypeScript safety model.

**Execution**
- Read:
  - `src/workflows/tsValidator.ts`
  - `test/workflow-ts-validator.test.ts`
- Edit:
  - `src/workflows/tsValidator.ts`
  - `test/workflow-ts-validator.test.ts`

**Acceptance criteria**
Validator rejects:
- top-level executable statements outside default function
- `this`
- `globalThis`
- computed access to banned globals
- arbitrary function calls not rooted in allowed local/ctx APIs
- dynamic import
- class declarations
- `new Function`
- `constructor.constructor`

---

### Step 11 — Harden TypeScript workflow runner

**Original doc links**
- `design.md` §6.2
- `plan.md` Step 11

**Description**  
Reduce risk from `new Function` runner and ensure validation is always enforced.

**Execution**
- Read:
  - `src/workflows/tsRunner.ts`
  - `src/workflows/tsValidator.ts`
- Edit:
  - `src/workflows/tsRunner.ts`
  - `test/workflow-ts-runner.test.ts`

**Acceptance criteria**
- Runner refuses execution unless validation passes.
- Runner records source hash and validation report.
- Runner provides only constrained context.
- Timeout test passes.
- Escape attempts fail before execution.

---

### Step 12 — Make composite draft persistence semantics explicit

**Original doc links**
- `design.md` §6.1.2
- `plan.md` Step 15

**Description**  
Ensure `pam_flow action=draft` always creates a durable draft requiring approval.

**Execution**
- Read:
  - `src/workflows/draftComposite.ts`
  - `src/facade/flowFacade.ts`
  - `src/services/agentEvolution.ts`
- Edit:
  - `src/facade/flowFacade.ts`
  - `src/workflows/draftComposite.ts`
  - `test/workflow-draft-composite.test.ts`

**Acceptance criteria**
- Draft action creates a draft revision.
- Draft is not active.
- Approval is required before normal execution.
- Behavior does not depend ambiguously on `approval === "required"`.

---

### Step 13 — Add real compact renderer profiles

**Original doc links**
- `design.md` §8
- `plan.md` Step 23

**Description**  
Implement compact result/progress renderers, not just family badges.

**Execution**
- Read:
  - `src/ui/renderers.ts`
  - `src/ui/pamToolBoxProfiles.ts`
  - `test/facade-renderers.test.ts`
- Edit:
  - `src/ui/renderers.ts`
  - `test/facade-renderers.test.ts`

**Acceptance criteria**
Dedicated compact summaries exist for:
- `pam_run`
- `pam_flow`
- `pam_jobs`
- `pam_doctor`
- `pam_artifacts`

Each summary shows:
- status
- key refs
- latest meaningful activity/warnings
- expandable details.

---

### Step 14 — Fix `/pam status <id>` compact alias

**Original doc links**
- `design.md` §7
- `plan.md` Step 24

**Description**  
Route `/pam status <id>` through `pam_jobs status`.

**Execution**
- Read:
  - `src/registerUi.ts`
  - `test/pam-commands-compact.test.ts`
- Edit:
  - `src/registerUi.ts`
  - `test/pam-commands-compact.test.ts`

**Acceptance criteria**
- `/pam status` keeps current global status behavior.
- `/pam status <id>` calls compact job status.
- Test verifies dispatch behavior, not only command registration.

---

### Step 15 — Fix `/pam run <natural language>` behavior

**Original doc links**
- `design.md` §7.1–7.2
- `plan.md` Step 24

**Description**  
Avoid mis-parsing freeform natural requests as target names.

**Execution**
- Read:
  - `src/registerUi.ts`
  - `src/facade/registryFacade.ts`
  - `src/facade/runFacade.ts`
- Edit:
  - `src/registerUi.ts`
  - `test/pam-commands-compact.test.ts`

**Acceptance criteria**
- `/pam run <known-agent> <task>` still runs known target.
- `/pam run <freeform request>` routes or asks for clarification instead of treating first word as target.
- Ambiguous target returns helpful registry/route guidance.

---

### Step 16 — Make `pam:doctor` use compact doctor

**Original doc links**
- `design.md` §7, §11
- `plan.md` Steps 19, 24

**Description**  
Unify `/pam doctor` and `pam:doctor` behavior.

**Execution**
- Read:
  - `src/registerUi.ts`
  - `src/doctor/index.ts`
- Edit:
  - `src/registerUi.ts`
  - `test/pam-commands-compact.test.ts`

**Acceptance criteria**
- `/pam doctor` and command `pam:doctor` both use `runPamDoctor`.
- Old ad hoc doctor either removed or exposed under a legacy/debug command.
- Tests cover both paths.

---

### Step 17 — Complete granular-tool deprecation guidance

**Original doc links**
- `design.md` §5
- `plan.md` Step 27

**Description**  
Ensure granular tools consistently say compact tools are preferred for normal use.

**Execution**
- Read:
  - `src/registerCoreTools.ts`
  - `src/registerOpsTools.ts`
  - `resources/skills/pam-orchestration/SKILL.md`
- Edit:
  - `src/registerCoreTools.ts`
  - `src/registerOpsTools.ts`
  - `resources/skills/pam-orchestration/SKILL.md`

**Acceptance criteria**
Granular prompt snippets/guidelines mention compact replacements where applicable:
- `pam_run_parallel` / `pam_chain_agents` → `pam_flow`
- `pam_status` / `pam_queue` / `pam_run_show` → `pam_jobs` or `/pam inspect`
- `pam_dispatch_task` → advanced queue control
- artifact/session/schema tools → `pam_artifacts`
- Tests or source assertion confirm wording.

---

### Step 18 — Fix docs naming and behavior drift

**Original doc links**
- `design.md` §4, §5, §6, §7
- `plan.md` Steps 1, 22, 25, 27

**Description**  
Update docs to match actual compact API behavior.

**Execution**
- Read:
  - `docs/compact-llm-api.md`
  - `docs/typescript-workflow-compiler.md`
  - `README.md`
  - `docs/programs.md`
  - `resources/skills/pam-orchestration/SKILL.md`
- Edit same files.

**Acceptance criteria**
- Docs consistently name `pam_registry_compact` if that remains the implemented compact registry tool.
- Natural workflow docs mention preview and compiler availability accurately.
- Granular tools are documented as advanced/full mode.
- Skill does not contradict compact-first guidance.

---

### Step 19 — Expand compact API E2E smoke coverage

**Original doc links**
- `plan.md` Step 26

**Description**  
Make the E2E smoke catch the gaps found in validation.

**Execution**
- Read:
  - `test/compact-api-e2e.test.ts`
  - fixed facade tests from previous steps
- Edit:
  - `test/compact-api-e2e.test.ts`

**Acceptance criteria**
E2E covers:
- registry route/reload
- `pam_run` sync
- `pam_run` background + `pam_jobs status`
- `pam_flow` TypeScript preview/run
- `pam_flow` natural preview with mocked compiler
- `pam_doctor` multiple real scopes
- `pam_artifacts read-ref`, `validate-ref`, `query-artifact`
- compact command aliases where practical.

---

### Step 20 — Run targeted validation suite

**Original doc links**
- `plan.md` Step 28

**Description**  
Verify the upgrade-specific surface.

**Execution**
Run:
```bash
PAM_FAKE_SDK_DISPATCH=1 bun test test/compact-api-e2e.test.ts
bun test test/workflow-*.test.ts test/facade-*.test.ts test/doctor-*.test.ts
bun test test/facade-renderers.test.ts test/renderers.test.ts test/pam-commands-compact.test.ts test/examples-smoke.test.ts
bun test test/tool-surface-mode.test.ts test/resources-discover.test.ts
bun run lint:artifacts
```

**Acceptance criteria**
- All targeted commands pass.
- No new failures in compact/workflow/doctor/renderers/commands tests.

---

### Step 21 — Run broad validation and classify remaining failures

**Original doc links**
- `plan.md` Step 28

**Description**  
Confirm whether remaining broad failures are unrelated or introduced by remediation.

**Execution**
Run:
```bash
PAM_FAKE_SDK_DISPATCH=1 bun run selftest
bun test test
```

**Acceptance criteria**
- If broad failures remain, classify them by cluster:
  - temp-store/invocation `ENOENT`
  - durable projections
  - attention
  - completions
  - public-surface
- Any new compact/workflow/doctor/artifact/command regression must be fixed before marking upgrade complete.
