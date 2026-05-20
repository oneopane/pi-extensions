# 13. Step-by-step implementation plan

Each step below is intentionally small and depends only on previous steps.

---

## Step 1 — Add compact API design docs

### Description

Create internal documentation for the compact tool surface and workflow compiler design.

### pi-subagents references to inspect

- `/tmp/pi-subagents/README.md:172-200` — product-level orchestration scaffolding and reusable prompt shortcut inventory.
- `/tmp/pi-subagents/README.md:240-320` — direct command UX, per-step task syntax, inline config, background/fork flags.
- `/tmp/pi-subagents/README.md:704-744` — compressed `subagent(...)` parameter/action table and status/control examples.
- `/tmp/pi-subagents/README.md:885-952` — async artifact layout, live progress, recursion guard, event model.
- `/tmp/pi-subagents/README.md:981-991` — upstream self-map of important implementation files.
- `/tmp/pi-subagents/skills/pi-subagents/SKILL.md:29-80` — agent-facing distinction between tool calls, slash commands, and reusable recipes.
- `/tmp/pi-subagents/skills/pi-subagents/SKILL.md:248-344` — output/file-only, chain, async, resume, doctor, and control guidance.
- `/tmp/pi-subagents/skills/pi-subagents/SKILL.md:550-666` — natural-language workflow recipe mapping and parent-orchestration constraints.

### Execution items

1. Read:
   - `README.md`
   - `src/registerCoreTools.ts`
   - `src/registerOpsTools.ts`
   - `src/registerSupport.ts`
   - `src/services/index.ts`
2. Create:
   - `docs/compact-llm-api.md`
3. Document:
   - compact tools
   - mapping to existing granular tools
   - workflow compiler concept
   - tool-surface modes
   - rollout strategy

### Verification

1. Confirm doc exists:
   - `test -f docs/compact-llm-api.md`
2. Review that every current major PAM tool category maps to a compact tool.
3. No code changes yet.

---

## Step 2 — Add facade tool schemas

### Description

Define TypeBox schemas and TypeScript types for compact tools.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/extension/schemas.ts:38-85` — task, parallel-task, and chain item TypeBox schema shapes.
- `/tmp/pi-subagents/src/extension/schemas.ts:86-168` — control overrides and the compressed `SubagentParams` schema.
- `/tmp/pi-subagents/src/shared/types.ts:134-228` — progress/result/details structures for compact tool output.
- `/tmp/pi-subagents/src/shared/types.ts:381-605` — extension state, action constants, and shared run/config constants.
- `/tmp/pi-subagents/README.md:704-731` — user-facing parameter table to compare against PAM compact schemas.

### Execution items

1. Read:
   - `src/registerSupport.ts`
   - `src/registerCoreTools.ts`
   - `src/types.ts`
2. Create:
   - `src/facade/schemas.ts`
   - `src/facade/types.ts`
3. Define schemas:
   - `PamRunParams`
   - `PamFlowParams`
   - `PamJobsParams`
   - `PamDoctorParams`
   - `PamArtifactsParams`
4. Export corresponding TS types.

### Verification

1. Run:
   - `bun test test/public-surface.test.ts`
   - or at minimum `bun test test/schema-form.test.ts` if schema rendering is affected
2. Typecheck via existing test command:
   - `bun test test`
   - if too broad, run targeted tests importing schema file.

---

## Step 3 — Implement `pam_jobs` facade service

### Description

Add the simplest compact facade first: background job management.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/runs/background/run-status.ts:60-140` — status result selection and revive hints for active/completed async runs.
- `/tmp/pi-subagents/src/runs/background/async-resume.ts:260-332` — revive/resume validation around persisted child session files.
- `/tmp/pi-subagents/src/runs/background/async-execution.ts:218-360` — async chain launch/status structure.
- `/tmp/pi-subagents/src/runs/background/async-execution.ts:480-590` — async single-run launch/status/result behavior.
- `/tmp/pi-subagents/src/runs/shared/subagent-control.ts:37-120` — control config resolution and event construction.
- `/tmp/pi-subagents/src/runs/shared/subagent-control.ts:164-226` — human-readable status/interrupt/nudge guidance for attention events.
- `/tmp/pi-subagents/README.md:733-744` — compact status/interrupt/resume action examples and semantics.

### Execution items

1. Read:
   - `src/services/dispatch.ts`
   - `src/services/runs.ts`
   - `src/registerCoreTools.ts`
   - `src/registerSupport.ts`
2. Create:
   - `src/facade/jobsFacade.ts`
3. Implement:
   - `list`
   - `status`
   - `await`
   - `interrupt`
   - `resume`
4. Internally call existing services:
   - `agentStatusService`
   - `awaitAgentService`
   - `interruptAgentService`
   - `resumeAgentService`
   - status/list services as needed

### Verification

1. Add test:
   - `test/facade-jobs.test.ts`
2. Test parameter mapping:
   - status by invocation ID
   - await by background ID
   - interrupt soft/hard mapping
   - resume message required
3. Run:
   - `bun test test/facade-jobs.test.ts`

---

## Step 4 — Register `pam_jobs` tool

### Description

Expose `pam_jobs` through Pi tool registration.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/extension/index.ts:222-286` — extension initialization, config loading, async tracker/watcher creation, and executor construction.
- `/tmp/pi-subagents/src/extension/index.ts:287-386` — tool execution bridge, slash bridge, and prompt-template bridge setup.
- `/tmp/pi-subagents/src/extension/index.ts:387-475` — `subagent` tool definition and registration.
- `/tmp/pi-subagents/src/extension/index.ts:476-516` — slash command, notify, control event, async completion, and widget registration.
- `/tmp/pi-subagents/src/runs/background/async-job-tracker.ts:28-70` — async job tracker hooks into UI widget updates.
- `/tmp/pi-subagents/src/runs/background/result-watcher.ts:48-160` — result watcher emitting async completion events.
- `/tmp/pi-subagents/src/runs/background/notify.ts:43-108` — parent notification handling for async completions.

### Execution items

1. Read:
   - `src/registerCoreTools.ts`
   - `src/ui/renderers.ts`
2. Create:
   - `src/facade/registerFacadeTools.ts`
3. Add `pam_jobs` registration using `PamJobsParams`.
4. Edit:
   - `index.ts`
   - call `registerFacadeTools(pi)` after core support is initialized
5. Ensure result rendering is compact text plus details.

### Verification

1. Run:
   - `bun test test/public-surface.test.ts`
2. Run selftest if available:
   - `PAM_FAKE_SDK_DISPATCH=1 bun run selftest`
3. Confirm tool appears in extension registration tests, if any.

---

## Step 5 — Implement `pam_run` facade service

### Description

Add unified single-target execution.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/runs/foreground/subagent-executor.ts:593-760` — mode inference, default context selection, repeated parallel counts, and execution error normalization.
- `/tmp/pi-subagents/src/runs/foreground/subagent-executor.ts:819-980` — fork-wrapping and async dispatch for single/parallel/chain modes.
- `/tmp/pi-subagents/src/runs/foreground/subagent-executor.ts:1959-2030` — top-level executor factory and action routing entry point.
- `/tmp/pi-subagents/src/runs/foreground/execution.ts:130-220` — single-run setup, progress/result initialization, control-event plumbing.
- `/tmp/pi-subagents/src/runs/foreground/execution.ts:680-870` — output-mode validation, artifact writing, model fallback, and final result assembly.
- `/tmp/pi-subagents/src/runs/shared/pi-args.ts:51-148` — how child runtime options are normalized into launch/session/tool/system-prompt flags; useful as a contrast, not an implementation target.

### Execution items

1. Read:
   - `src/services/dispatch.ts`
   - `src/services/registry.ts`
   - `src/flow.ts`
   - `src/registerCoreTools.ts`
2. Create:
   - `src/facade/runFacade.ts`
3. Implement target resolution:
   - lookup typed registry agent
   - determine model-backed vs composite if available
   - fallback to durable freeform call
4. Implement execution modes:
   - sync typed
   - sync freeform
   - composite
   - background spawn
5. Normalize output shape.

### Verification

1. Add:
   - `test/facade-run.test.ts`
2. Test:
   - typed target with JSON input
   - freeform text input
   - composite target
   - background execution
   - unknown target error
3. Run:
   - `bun test test/facade-run.test.ts`

---

## Step 6 — Register `pam_run` tool

### Description

Expose unified run tool.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/extension/index.ts:387-475` — compact tool registration, renderer attachment, argument preparation, and execution/update callback shape.
- `/tmp/pi-subagents/src/tui/render.ts:948-1068` — compact result renderer shape for single/parallel/chain outcomes.

### Execution items

1. Edit:
   - `src/facade/registerFacadeTools.ts`
2. Register:
   - `pam_run`
3. Add prompt snippet:
   - use for one agent/composite
   - use `pam_flow` for multi-step orchestration
   - use `pam_jobs` for background management

### Verification

1. Run:
   - `bun test test/public-surface.test.ts`
   - `bun test test/facade-run.test.ts`
2. Confirm no existing granular run tools break.

---

## Step 7 — Implement initial `pam_registry` compact enhancement

### Description

Either enhance existing `pam_registry` or route compact registry calls through a facade.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/agents/agent-selection.ts:3-23` — precedence/merge rules for user/project/builtin agents; use as UX inspiration for route/list summaries, not as PAM registry design.
- `/tmp/pi-subagents/src/agents/agents.ts:725-780` — discovery API shape and aggregate discovery result.
- `/tmp/pi-subagents/src/agents/agent-management.ts:634-643` — management action dispatcher shape for list/get/create/update/delete; useful when deciding how much to compress registry actions.

### Execution items

1. Read:
   - `src/services/registry.ts`
   - `src/services/agentEvolution.ts`
   - `src/registerCoreTools.ts`
2. Create:
   - `src/facade/registryFacade.ts`
3. Implement actions:
   - `reload`
   - `route`
   - `list`
   - `show`
   - `validate`
4. Defer create/edit/approve if they are already acceptable in existing `pam_registry`, or map them if simple.

### Verification

1. Add:
   - `test/facade-registry.test.ts`
2. Test:
   - route agents
   - list agents/policies/prompts
   - show missing ID
   - reload call
3. Run:
   - `bun test test/facade-registry.test.ts`

---

## Step 8 — Define workflow TypeScript context types

### Description

Create the constrained TypeScript workflow API surface.

### Execution items

1. Read:
   - `src/flow.ts`
   - `src/sdk/types.ts`
   - `src/sdk/define.ts`
2. Create:
   - `src/workflows/types.ts`
3. Define:
   - `PamAdhocWorkflowContext`
   - `PamWorkflowPreview`
   - `PamWorkflowValidationResult`
   - `PamWorkflowRunResult`
   - allowed operation metadata types

### Verification

1. Add:
   - `test/workflow-types.test.ts`
2. Verify types import without runtime side effects.
3. Run:
   - `bun test test/workflow-types.test.ts`

---

## Step 9 — Add TypeScript workflow static validator

### Description

Validate generated TS before execution.

### Execution items

1. Check whether `typescript` dependency exists.
2. If not, edit:
   - `package.json`
   - add `typescript`
3. Create:
   - `src/workflows/tsValidator.ts`
4. Implement AST checks:
   - no imports for ephemeral workflows
   - must export default async function or allowed wrapper
   - no `eval`
   - no `Function`
   - no `process`
   - no `require`
   - no Node builtins
   - no unbounded `while`
   - only allowed `ctx` API member roots
5. Return structured validation diagnostics.

### Verification

1. Add:
   - `test/workflow-ts-validator.test.ts`
2. Test valid workflow.
3. Test invalid imports.
4. Test invalid process access.
5. Test invalid eval.
6. Run:
   - `bun test test/workflow-ts-validator.test.ts`

---

## Step 10 — Add TypeScript workflow preview builder

### Description

Create preview metadata from validated TS.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/agents/chain-serializer.ts:64-124` — simple chain parsing/serialization conventions and output/outputMode handling.
- `/tmp/pi-subagents/src/runs/foreground/chain-execution.ts:352-460` — chain execution state assembly and task templating setup.
- `/tmp/pi-subagents/src/runs/foreground/chain-execution.ts:500-620` — parallel step execution inside chains.
- `/tmp/pi-subagents/src/runs/foreground/chain-execution.ts:700-830` — sequential step execution, output validation, and progress propagation.

### Execution items

1. Read:
   - `src/workflows/tsValidator.ts`
   - `src/services/registry.ts`
2. Create:
   - `src/workflows/preview.ts`
3. Extract approximate:
   - agent IDs used in `ctx.flow.call/spawn`
   - policies, if statically visible
   - parallel/chain/loop usage
   - warnings for dynamic agent IDs
4. Validate referenced agents exist when statically known.

### Verification

1. Add:
   - `test/workflow-preview.test.ts`
2. Test extraction of:
   - two calls
   - parallel block
   - missing agent warning
3. Run:
   - `bun test test/workflow-preview.test.ts`

---

## Step 11 — Add ephemeral TypeScript workflow runner

### Description

Execute validated ad hoc TS workflows using PAM flow runtime.

### Execution items

1. Read:
   - `src/flow.ts`
   - `src/services/context.ts`
   - `src/store.ts`
2. Create:
   - `src/workflows/tsRunner.ts`
3. Implement:
   - validate first
   - transpile TS to JS
   - execute with constrained context
   - enforce timeout
   - record generated source hash in store event
   - return normalized result
4. Avoid exposing Node globals in runner as much as practical.

### Verification

1. Add:
   - `test/workflow-ts-runner.test.ts`
2. Use fake/mock dispatch path.
3. Test:
   - simple call
   - parallel call
   - validation failure prevents run
   - timeout behavior
4. Run:
   - `PAM_FAKE_SDK_DISPATCH=1 bun test test/workflow-ts-runner.test.ts`

---

## Step 12 — Add natural-language workflow compiler prompt

### Description

Create the prompt and service that asks an LLM to convert natural language to TypeScript.

### pi-subagents references to inspect

- `/tmp/pi-subagents/skills/pi-subagents/SKILL.md:29-80` — natural-language recipes converted into tool calls.
- `/tmp/pi-subagents/skills/pi-subagents/SKILL.md:550-666` — common workflow recipes and parent-orchestrator constraints to translate into TypeScript compiler prompt rules.
- `/tmp/pi-subagents/prompts/parallel-review.md:5-54` — example of a reusable natural-language workflow recipe that should become generated TS, not a manifest.
- `/tmp/pi-subagents/prompts/review-loop.md:5-39` — parent-controlled loop recipe and stop conditions.
- `/tmp/pi-subagents/prompts/parallel-context-build.md:5-48` — chain-with-parallel-step recipe and output artifact expectations.
- `/tmp/pi-subagents/prompts/gather-context-and-clarify.md:5-9` — context-gathering then clarification workflow shape.

### Execution items

1. Read:
   - `src/sdkDispatch.ts`
   - `src/services/registry.ts`
   - `resources/prompts/pam-design-agent.md`
2. Create:
   - `src/workflows/prompts.ts`
   - `src/workflows/naturalCompiler.ts`
3. Compiler should include:
   - registry routing table
   - available agent summaries
   - input/output schema summaries
   - TypeScript workflow context instructions
   - safety constraints
   - “return TypeScript only”
4. Implement compile result:
   - source
   - model metadata if available
   - diagnostics

### Verification

1. Add:
   - `test/workflow-natural-compiler.test.ts`
2. Mock model/compiler response.
3. Test:
   - compiler prompt includes available agents
   - output is passed to validator
   - invalid generated TS returns diagnostics
4. Run:
   - `bun test test/workflow-natural-compiler.test.ts`

---

## Step 13 — Implement `pam_flow` facade service

### Description

Unify natural/TS preview/run/draft behavior.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/runs/foreground/subagent-executor.ts:593-760` — how one facade routes management/single/parallel/chain modes.
- `/tmp/pi-subagents/src/runs/foreground/subagent-executor.ts:819-980` — async-vs-foreground dispatch decisions.
- `/tmp/pi-subagents/src/runs/foreground/chain-execution.ts:500-620` — parallel groups inside chains.
- `/tmp/pi-subagents/src/runs/background/async-execution.ts:218-360` — background chain shape; useful for result normalization and progress summaries.

### Execution items

1. Read:
   - `src/workflows/naturalCompiler.ts`
   - `src/workflows/tsValidator.ts`
   - `src/workflows/preview.ts`
   - `src/workflows/tsRunner.ts`
   - `src/services/agentEvolution.ts`
2. Create:
   - `src/facade/flowFacade.ts`
3. Implement:
   - `mode: "typescript", action: "preview"`
   - `mode: "typescript", action: "run"`
   - `mode: "natural", action: "preview"`
   - `mode: "natural", action: "run"`
4. For `draft`, call draft-composite service once implemented; initially return “not implemented” if needed.

### Verification

1. Add:
   - `test/facade-flow.test.ts`
2. Test:
   - TS preview
   - TS run
   - natural preview with mocked compiler
   - natural run requires validation
3. Run:
   - `PAM_FAKE_SDK_DISPATCH=1 bun test test/facade-flow.test.ts`

---

## Step 14 — Register `pam_flow` tool

### Description

Expose workflow compiler/executor to LLMs.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/extension/index.ts:287-386` — bridge patterns for slash/prompt-template initiated executions.
- `/tmp/pi-subagents/src/slash/prompt-template-bridge.ts:1-80` — event protocol shape for prompt-template delegation.
- `/tmp/pi-subagents/src/slash/prompt-template-bridge.ts:271-360` — prompt-template request execution and cancellation handling.

### Execution items

1. Edit:
   - `src/facade/registerFacadeTools.ts`
2. Register:
   - `pam_flow`
3. Prompt guidance:
   - use `preview` before running natural workflows
   - use `draft` for reusable workflows
   - do not use for simple single-agent calls

### Verification

1. Run:
   - `bun test test/facade-flow.test.ts`
   - `bun test test/public-surface.test.ts`

---

## Step 15 — Add durable composite draft generation

### Description

Implement `pam_flow action=draft`.

### Execution items

1. Read:
   - `src/services/agentEvolution.ts`
   - `src/sdk/define.ts`
   - `examples/agents/implement-with-review.ts`
2. Create:
   - `src/workflows/draftComposite.ts`
3. Implement:
   - wrap generated body into `defineCompositeAgent`
   - generate ID/name
   - include input/output schemas
   - validate module shape
   - create draft revision using existing service
4. Integrate into:
   - `src/facade/flowFacade.ts`

### Verification

1. Add:
   - `test/workflow-draft-composite.test.ts`
2. Test:
   - draft created
   - draft not active
   - approval path still required
3. Run:
   - `bun test test/workflow-draft-composite.test.ts`

---

## Step 16 — Implement initial `pam_doctor` service framework

### Description

Create shared diagnostic types and framework.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/extension/doctor.ts:1-80` — diagnostic input/dependency shape.
- `/tmp/pi-subagents/src/extension/doctor.ts:120-190` — report assembly, discovered-agent/chain counts, async support, context, and intercom checks.
- `/tmp/pi-subagents/README.md:228-236` — user-facing doctor fallback guidance when messages/attention do not appear.

### Execution items

1. Read:
   - `src/services/index.ts`
   - `src/store.ts`
   - `src/core/storage/*`
2. Create:
   - `src/doctor/types.ts`
   - `src/doctor/index.ts`
3. Implement diagnostic item format.
4. Implement scope dispatcher.

### Verification

1. Add:
   - `test/doctor-framework.test.ts`
2. Test:
   - unknown scope
   - all scope aggregates
   - severity aggregation
3. Run:
   - `bun test test/doctor-framework.test.ts`

---

## Step 17 — Implement registry and agent doctor scopes

### Description

Add first useful doctor diagnostics.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/extension/doctor.ts:120-190` — registry/discovery-style doctor report structure.
- `/tmp/pi-subagents/src/agents/agents.ts:725-780` — discovery summaries used by doctor-style checks.
- `/tmp/pi-subagents/src/agents/agent-management.ts:634-643` — error handling and management action patterns for missing/invalid definitions.

### Execution items

1. Read:
   - `src/services/registry.ts`
   - `src/core/registry/loader.ts`
   - `src/core/registry/revisions.ts`
2. Create:
   - `src/doctor/registryDoctor.ts`
   - `src/doctor/agentDoctor.ts`
3. Checks:
   - registry reload works
   - definitions load
   - duplicate IDs
   - active revision exists
   - source path readable
   - policy references resolve
   - schema present

### Verification

1. Add:
   - `test/doctor-registry-agent.test.ts`
2. Test:
   - healthy fixture
   - missing agent
   - bad source path
3. Run:
   - `bun test test/doctor-registry-agent.test.ts`

---

## Step 18 — Implement storage/runtime doctor scopes

### Description

Check PAM store and runtime readiness.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/extension/index.ts:222-286` — runtime directory creation, cleanup, config load, and watcher/tracker initialization.
- `/tmp/pi-subagents/src/extension/doctor.ts:1-80` — doctor dependency injection for runtime/session/config checks.
- `/tmp/pi-subagents/README.md:885-899` — async session/artifact directory layout and files to analogize against PAM store/manifests/events.

### Execution items

1. Read:
   - `src/store.ts`
   - `src/core/storage/jsonBackend.ts`
   - `src/core/storage/sqliteBackend.ts`
   - `src/sdkDispatch.ts`
2. Create:
   - `src/doctor/storageDoctor.ts`
   - `src/doctor/runtimeDoctor.ts`
3. Checks:
   - store init/load
   - event append dry record
   - manifests dir writable
   - prompt snapshots writable
   - SDK dispatch availability
   - current session binding availability if context provides it

### Verification

1. Add:
   - `test/doctor-storage-runtime.test.ts`
2. Test with temp store.
3. Run:
   - `bun test test/doctor-storage-runtime.test.ts`

---

## Step 19 — Register `pam_doctor` tool

### Description

Expose diagnostics.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/slash/slash-commands.ts:521-525` — slash command mapping for doctor.
- `/tmp/pi-subagents/src/extension/index.ts:387-475` — tool registration pattern for management/doctor actions.
- `/tmp/pi-subagents/src/extension/doctor.ts:170-199` — formatted doctor report output.

### Execution items

1. Edit:
   - `src/facade/registerFacadeTools.ts`
2. Register:
   - `pam_doctor`
3. Format output:
   - concise summary
   - counts by severity
   - recommended fixes
   - details in `details`

### Verification

1. Run:
   - `bun test test/doctor-framework.test.ts`
   - `bun test test/public-surface.test.ts`
2. Manual smoke:
   - call `pam_doctor({scope:"registry"})`

---

## Step 20 — Implement `pam_artifacts` facade

### Description

Compress refs/audit/session/schema operations.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/shared/artifacts.ts:15-43` — artifact path derivation and write helpers.
- `/tmp/pi-subagents/src/runs/shared/single-output.ts:59-154` — `file-only` validation, saved-output references, and compact output text.
- `/tmp/pi-subagents/src/runs/foreground/execution.ts:784-870` — artifact writing during foreground execution.
- `/tmp/pi-subagents/src/tui/render.ts:1010-1054` — artifact references in rendered results.
- `/tmp/pi-subagents/README.md:729-731` — user-facing `file-only` semantics and chain propagation.

### Execution items

1. Read:
   - `src/services/artifacts.ts`
   - `src/services/audits.ts`
   - `src/services/schema.ts`
   - `src/session-search.ts`
   - `src/structuredRefs.ts`
2. Create:
   - `src/facade/artifactsFacade.ts`
3. Implement actions:
   - `read-ref`
   - `validate-ref`
   - `audit`
   - `schema-validate`
   - `session-search`
   - `session-excerpt`

### Verification

1. Add:
   - `test/facade-artifacts.test.ts`
2. Test:
   - bounded read
   - invalid ref
   - schema validation pass/fail
3. Run:
   - `bun test test/facade-artifacts.test.ts`

---

## Step 21 — Add tool-surface mode configuration

### Description

Allow compact/full/both registration strategy.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/extension/index.ts:222-230` — child-process guard that prevents recursive extension registration.
- `/tmp/pi-subagents/src/runs/shared/pi-args.ts:123-148` — environment variables used to mark child runs and constrain inherited runtime features.
- `/tmp/pi-subagents/README.md:919-937` — recursion guard behavior and configuration precedence.
- `/tmp/pi-subagents/skills/pi-subagents/SKILL.md:661-666` — parent/child authority boundary instructions.

### Execution items

1. Read:
   - `index.ts`
   - `src/registerCoreTools.ts`
   - `src/registerOpsTools.ts`
   - `src/registerSupport.ts`
2. Edit/create:
   - `src/registerSupport.ts`
   - maybe `src/config.ts`
3. Add:
   - env/config reading for `PAM_TOOL_SURFACE`
   - default `both`
4. Edit:
   - `index.ts`
5. Registration logic:
   - compact/both register facade
   - full/both register granular tools

### Verification

1. Add:
   - `test/tool-surface-mode.test.ts`
2. Test:
   - compact registers facade only
   - full registers old tools
   - both registers both
3. Run:
   - `bun test test/tool-surface-mode.test.ts`

---

## Step 22 — Update PAM skill instructions

### Description

Teach LLMs to prefer compact tools.

### pi-subagents references to inspect

- `/tmp/pi-subagents/skills/pi-subagents/SKILL.md:29-80` — compact skill guidance for tool-vs-command-vs-recipe usage.
- `/tmp/pi-subagents/skills/pi-subagents/SKILL.md:248-344` — operational guidance for chain, async, resume, doctor, and control.
- `/tmp/pi-subagents/skills/pi-subagents/SKILL.md:550-666` — best practices and common workflow mappings.
- `/tmp/pi-subagents/README.md:172-200` — concise product-level guidance worth mirroring in PAM docs.

### Execution items

1. Read:
   - `resources/skills/pam-orchestration/SKILL.md`
2. Edit:
   - `resources/skills/pam-orchestration/SKILL.md`
3. Add guidance:
   - use `pam_run` for one target
   - use `pam_flow` for orchestration
   - use `pam_jobs` for background
   - use `pam_registry` for definitions
   - use `pam_doctor` for diagnostics
   - granular tools only for advanced exact control

### Verification

1. Run:
   - `bun test test/resources-discover.test.ts`
2. Manually inspect skill text for contradictions.

---

## Step 23 — Add compact UI renderers

### Description

Add concise renderers for compact facade results.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/tui/render.ts:819-900` — async widget rendering and context badges.
- `/tmp/pi-subagents/src/tui/render.ts:948-1068` — grouped result rendering for compact child outcomes.
- `/tmp/pi-subagents/src/tui/render.ts:1100-1257` — expanded progress/artifact/detail rendering.
- `/tmp/pi-subagents/README.md:901-908` — user-facing live progress behavior and expand affordance.

### Execution items

1. Read:
   - `src/ui/renderers.ts`
   - `src/ui/components.ts`
   - `src/ui/timelineView.ts`
2. Edit:
   - `src/ui/renderers.ts`
3. Add renderers for:
   - `pam_run`
   - `pam_flow`
   - `pam_jobs`
   - `pam_doctor`
4. Keep details expandable.

### Verification

1. Add:
   - `test/facade-renderers.test.ts`
2. Run:
   - `bun test test/facade-renderers.test.ts`
   - `bun test test/renderers.test.ts`

---

## Step 24 — Add `/pam` command aliases

### Description

Add human command layer using compact tools.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/slash/slash-commands.ts:67-90` — extraction of background/fork flags.
- `/tmp/pi-subagents/src/slash/slash-commands.ts:408-525` — `/run`, `/chain`, `/run-chain`, `/parallel`, and doctor command registration.
- `/tmp/pi-subagents/src/slash/slash-bridge.ts:1-120` — bridge from slash commands to extension execution with cancellation/update handling.
- `/tmp/pi-subagents/README.md:240-320` — human-facing command syntax and examples to contrast with PAM natural-language-first commands.

### Execution items

1. Read:
   - `src/registerUi.ts`
   - `src/ui/commandMetadata.ts`
   - `src/ui/actionDefinitions.ts`
   - `src/ui/actionRunner.ts`
2. Edit/create:
   - command definitions for:
     - `/pam run`
     - `/pam flow`
     - `/pam jobs`
     - `/pam status`
     - `/pam await`
     - `/pam stop`
     - `/pam resume`
     - `/pam route`
     - `/pam reload`
     - `/pam doctor`
3. Wire commands to facade services.

### Verification

1. Add:
   - `test/pam-commands-compact.test.ts`
2. Test parsing and dispatch target.
3. Run:
   - `bun test test/pam-commands-compact.test.ts`
   - `bun test test/completions.test.ts`

---

## Step 25 — Add workflow compiler docs and examples

### Description

Document natural-language-to-TypeScript workflow usage.

### pi-subagents references to inspect

- `/tmp/pi-subagents/README.md:172-200` — orchestration pattern and optional shortcut descriptions.
- `/tmp/pi-subagents/README.md:240-320` — command examples and inline config documentation.
- `/tmp/pi-subagents/README.md:885-952` — advanced runtime docs for async/live progress/events.
- `/tmp/pi-subagents/prompts/parallel-review.md:5-54` — example prompt shortcut docs.
- `/tmp/pi-subagents/prompts/review-loop.md:5-39` — loop docs and stop conditions.
- `/tmp/pi-subagents/prompts/parallel-handoff-plan.md:5-53` — parallel plus synthesis workflow docs.

### Execution items

1. Create:
   - `docs/typescript-workflow-compiler.md`
   - `examples/flows/natural-to-ts-workflow.ts`
2. Update:
   - `README.md`
   - `docs/programs.md`
   - `docs/typed-runtime-design.md` if relevant
3. Include examples:
   - preview natural workflow
   - run ephemeral TS
   - draft composite from natural language
   - approve and run durable workflow

### Verification

1. Run:
   - `bun test test/examples-smoke.test.ts`
2. Manually verify docs reference actual tool names/schemas.

---

## Step 26 — Add end-to-end compact API smoke test

### Description

Verify compact APIs work together.

### pi-subagents references to inspect

- `/tmp/pi-subagents/test/integration/single-execution.test.ts:116-165` — baseline single-run success expectations.
- `/tmp/pi-subagents/test/integration/single-execution.test.ts:562-609` — progress and live-activity expectations.
- `/tmp/pi-subagents/test/integration/single-execution.test.ts:688-758` — artifact and file-only output expectations.
- `/tmp/pi-subagents/test/integration/parallel-execution.test.ts:134-215` — parallel execution, independent results, output paths, and file-only aggregation.
- `/tmp/pi-subagents/test/integration/chain-execution.test.ts:155-332` — sequential chains, `{previous}`, `{task}`, `chain_dir`, and failure behavior.
- `/tmp/pi-subagents/test/integration/chain-execution.test.ts:515-598` — parallel steps within chains and file-only aggregation.
- `/tmp/pi-subagents/test/integration/async-execution.test.ts:188-245` — async launch message and top-level async parallel conversion expectations.
- `/tmp/pi-subagents/test/integration/async-status.test.ts:15-85` — async status formatting and attention-state expectations.
- `/tmp/pi-subagents/test/integration/top-level-async.test.ts:16-36` — force-top-level-async behavior.

### Execution items

1. Create:
   - `test/compact-api-e2e.test.ts`
2. Test sequence:
   - reload/route registry through `pam_registry`
   - run one fake agent through `pam_run`
   - start background job
   - inspect via `pam_jobs`
   - preview simple TS through `pam_flow`
   - doctor all summary

### Verification

1. Run:
   - `PAM_FAKE_SDK_DISPATCH=1 bun test test/compact-api-e2e.test.ts`
2. Run broader:
   - `PAM_FAKE_SDK_DISPATCH=1 bun run selftest`

---

## Step 27 — Deprecation/guidance pass for granular tools

### Description

Make compact tools the recommended LLM surface while preserving old tools.

### pi-subagents references to inspect

- `/tmp/pi-subagents/src/extension/schemas.ts:101-168` — compact tool descriptions for LLM-facing schema text.
- `/tmp/pi-subagents/skills/pi-subagents/SKILL.md:29-39` — concise instruction pattern for choosing tool vs command.
- `/tmp/pi-subagents/README.md:602-731` — parameter reference wording to compare against PAM compact tool docs.

### Execution items

1. Read:
   - `src/registerCoreTools.ts`
   - `src/registerOpsTools.ts`
2. Edit prompt snippets/guidelines:
   - granular tools mention “advanced/exact-control use”
   - compact tools mention “preferred for normal use”
3. Update:
   - `README.md`
   - PAM skill

### Verification

1. Run:
   - `bun test test/public-surface.test.ts`
2. Manually inspect generated tool prompt snippets if tests expose them.

---

## Step 28 — Final validation and audit

### Description

Run full validation suite.

### pi-subagents references to inspect

- `/tmp/pi-subagents/package.json:36-42` — unit/integration test command split.
- `/tmp/pi-subagents/test/unit/schemas.test.ts:108-181` — compact schema test organization.
- `/tmp/pi-subagents/test/unit/doctor.test.ts:50-137` — doctor report unit-test organization.
- `/tmp/pi-subagents/test/unit/run-status.test.ts:19-115` — status/revive output unit-test organization.
- `/tmp/pi-subagents/test/unit/render-helpers.test.ts:13-28` — small renderer helper unit tests.
- `/tmp/pi-subagents/test/integration/single-execution.test.ts:116-165` — sync execution integration baseline.
- `/tmp/pi-subagents/test/integration/async-execution.test.ts:188-245` — async integration baseline.
- `/tmp/pi-subagents/test/integration/chain-execution.test.ts:155-332` — chain integration baseline.
- `/tmp/pi-subagents/test/integration/parallel-execution.test.ts:134-215` — parallel integration baseline.

### Execution items

1. Run:
   - `bun test test`
2. Run:
   - `PAM_FAKE_SDK_DISPATCH=1 bun run selftest`
3. Run:
   - `bun run lint:artifacts`
4. Run targeted workflow tests:
   - `bun test test/workflow-*.test.ts`
   - `bun test test/facade-*.test.ts`
   - `bun test test/doctor-*.test.ts`

### Verification

1. All tests pass.
2. New docs exist.
3. Compact tools registered.
4. Old tools still work in `both` mode.
5. Skill/docs recommend compact tools.
6. Natural-language workflow preview produces validated TypeScript.
7. Draft workflow path requires approval before execution.

---

# 14. Recommended milestone grouping

## Milestone A — Compact execution/control API

Steps:

1. docs
2. schemas
3. `pam_jobs`
4. register `pam_jobs`
5. `pam_run`
6. register `pam_run`
7. compact registry

Outcome:

> Most routine single-agent/background work can use compact tools.

## Milestone B — TypeScript workflow compiler

Steps:

8. workflow types
9. TS validator
10. preview builder
11. TS runner
12. natural compiler
13. `pam_flow`
14. register `pam_flow`
15. draft composites

Outcome:

> Natural language can become previewable/runnable/draftable TypeScript workflows.

## Milestone C — Doctor

Steps:

16. doctor framework
17. registry/agent doctor
18. storage/runtime doctor
19. register `pam_doctor`

Outcome:

> PAM has serious diagnostics.

## Milestone D — Supporting polish

Steps:

20. artifacts facade
21. tool surface mode
22. skill update
23. compact renderers
24. commands
25. docs/examples
26. e2e
27. guidance/deprecation
28. final validation

Outcome:

> Compact API is productized and documented.
