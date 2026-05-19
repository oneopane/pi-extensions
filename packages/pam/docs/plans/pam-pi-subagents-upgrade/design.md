# Design Document: PAM Compact LLM API + TypeScript Workflow Compiler

## 0. Executive summary

PAM already has the durable runtime that `pi-subagents` approximates ergonomically: agent calls, typed runs, composites, background invocations, status/await/resume/interrupt, registry, policies, artifacts, audit, and flow algebra.

The proposed change is **not** to add a pi-subagents clone or duplicate runtime. The change is to introduce a smaller, intent-oriented **LLM-facing API** and a **natural-language-to-TypeScript workflow path** on top of existing PAM services.

The target design:

```text
LLM / user
  ↓
Compact PAM tools + /pam commands
  ↓
Natural-language workflow compiler, when needed
  ↓
Generated TypeScript flow/composite code
  ↓
Existing PAM flow/runtime/services
  ↓
Existing durable store, manifests, policies, sessions, audit, UI
```

Primary API surface:

```text
pam_run       - run one agent/composite, sync or background
pam_flow      - draft/preview/run TypeScript workflows, optionally from natural language
pam_jobs      - list/status/await/interrupt/resume background work
pam_registry  - reload/route/list/show/create/edit/approve typed definitions
pam_doctor    - diagnose PAM setup/runtime/agents/workflows
pam_artifacts - refs/audit/schema/session support
```

Existing granular tools should remain available in advanced/full mode, but the default LLM-facing guidance should prefer the compact tools.

---

# 1. Goals

## 1.1 Product goals

1. Reduce LLM tool-selection complexity.
2. Preserve PAM’s existing durable typed runtime.
3. Make common orchestration actions easier:
   - run one agent
   - run background job
   - inspect/resume/interrupt job
   - route/select agents
   - draft/run a workflow
   - diagnose setup
4. Support ad hoc natural-language orchestration by compiling to TypeScript.
5. Keep TypeScript as the only workflow definition format.
6. Avoid JSON/YAML workflow manifests.
7. Keep serious reusable workflows as normal PAM composite agents/programs.
8. Add pi-subagents-style ergonomic strengths without importing its runtime model.

## 1.2 Non-goals

1. Do not migrate pi-subagents’ bundled agents.
2. Do not add Markdown-agent compatibility as part of this work.
3. Do not add git worktree/Jujutsu workspace isolation in this phase.
4. Do not replace PAM’s internal service layer.
5. Do not remove existing granular tools immediately.
6. Do not introduce a second workflow manifest language.

---

# 2. Existing PAM capabilities being preserved

PAM already has:

- `defineAgent`
- `defineCompositeAgent`
- `definePolicy`
- `definePrompt`
- typed registry loading
- draft/approval lifecycle
- `pam_run_typed`
- `pam_call_agent`
- `pam_run_composite`
- `pam_spawn_agent`
- `pam_agent_status`
- `pam_await_agent`
- `pam_interrupt_agent`
- `pam_resume_agent`
- `pam_run_parallel`
- `pam_chain_agents`
- `pam_registry`
- `pam_audit`
- `pam_artifact`
- `pam_schema_validate`
- `createFlow()`
- `flow.call`
- `flow.spawn`
- `flow.await`
- `flow.parallel`
- `flow.chain`
- `flow.loop`
- `flow.thread`
- `flow.forkFrom`
- durable runs/tasks/invocations/events/manifests
- policy enforcement
- structured output validation
- session bindings
- UI projections

The proposed compact API should mostly delegate to these.

---

# 3. Why change the LLM-facing API?

## 3.1 Current issue

PAM exposes many precise tools. This is powerful, but it makes LLM tool selection harder.

For example, to run an agent the LLM may need to choose among:

- `pam_run_typed`
- `pam_call_agent`
- `pam_run_composite`
- `pam_spawn_agent`
- `pam_run_agent`

To manage background work:

- `pam_agent_status`
- `pam_await_agent`
- `pam_interrupt_agent`
- `pam_resume_agent`
- `pam_status`
- `pam_queue`
- `pam_run_show`

To compose work:

- `pam_run_parallel`
- `pam_chain_agents`
- `pam_run_composite`
- direct `createFlow` in code

The LLM should not need to understand all internal distinctions for routine orchestration.

## 3.2 Desired model

Expose a smaller set of intent-level tools:

```text
“I want to run something”          → pam_run
“I want to orchestrate a workflow” → pam_flow
“I want to manage background work” → pam_jobs
“I want to inspect definitions”    → pam_registry
“I want to diagnose PAM”           → pam_doctor
“I want refs/audit/session stuff”  → pam_artifacts
```

This gives pi-subagents-style compression without losing PAM semantics.

---

# 4. Proposed compact tool API

## 4.1 `pam_run`

Purpose:

> Unified single-target execution.

Replaces most LLM-facing uses of:

- `pam_run_typed`
- `pam_call_agent`
- `pam_run_composite`
- `pam_spawn_agent`

Suggested schema:

```ts
{
  target: string;
  input: string | Record<string, unknown>;
  inputMode?: "auto" | "text" | "json";
  execution?: "sync" | "background";
  policy?: string;
  context?: "fresh" | "fork";
  timeoutMs?: number;
  artifacts?: string[];
  model?: string;
  cwd?: string;
}
```

Behavior:

1. Resolve `target` through typed registry.
2. If target is typed model-backed/composite and input is JSON-compatible:
   - use typed execution path.
3. If input is text/freeform:
   - use durable `callAgentService` compatibility path.
4. If `execution === "background"`:
   - use `spawnAgentService`.
5. Return compact result:
   - status
   - output/final response
   - run ID
   - invocation ID
   - task ID
   - manifest ref
   - session ref
   - structured output, if available

Important design choice:

- `pam_run` does not create a new runtime.
- It is a router/facade over existing PAM services.

---

## 4.2 `pam_flow`

Purpose:

> Draft, preview, or run TypeScript workflows.

This is the most important new surface.

Suggested schema:

```ts
{
  mode: "natural" | "typescript";
  action: "preview" | "run" | "draft";
  spec: string;
  input?: Record<string, unknown> | string;
  name?: string;
  policy?: string;
  timeoutMs?: number;
  approval?: "required" | "allow-ephemeral";
}
```

Actions:

### `preview`

Natural language or TypeScript goes through validation and returns:

- generated TypeScript
- explanation
- required agents
- required policies
- expected flow shape
- warnings
- validation errors

No execution.

### `run`

Runs an ephemeral TypeScript workflow after validation.

Recommended default:

- if source came from natural language, first return preview unless caller explicitly requests run
- if caller requests run, run only if static validation passes

### `draft`

Creates a durable TypeScript composite-agent draft using existing PAM agent revision lifecycle.

Draft requires normal approval before execution.

---

## 4.3 `pam_jobs`

Purpose:

> Unified background work control.

Replaces LLM-facing uses of:

- `pam_agent_status`
- `pam_await_agent`
- `pam_interrupt_agent`
- `pam_resume_agent`
- parts of `pam_status`
- parts of `pam_queue`

Suggested schema:

```ts
{
  action: "list" | "status" | "await" | "interrupt" | "resume";
  id?: string;
  idKind?: "auto" | "backgroundId" | "invocationId" | "runId" | "taskId";
  message?: string;
  mode?: "soft" | "hard";
  timeoutMs?: number;
  pollIntervalMs?: number;
  includeResult?: boolean;
}
```

Behavior:

- `list`: summarize active/recent background invocations and queued work.
- `status`: call status service.
- `await`: call await service.
- `interrupt`: call interrupt service.
- `resume`: call resume service.

Return should be compact by default but include durable refs.

---

## 4.4 `pam_registry`

Purpose:

> Unified registry/governance interaction.

PAM already has `pam_registry`; this can either be upgraded or kept as the compact tool.

Suggested schema:

```ts
{
  action:
    | "reload"
    | "route"
    | "list"
    | "show"
    | "validate"
    | "create-draft"
    | "edit-draft"
    | "approve";

  kind?: "agent" | "composite" | "prompt" | "policy" | "workflow";
  id?: string;
  source?: string;
  sourcePath?: string;
  cwd?: string;
  projectRoot?: string;
  globalRoot?: string;
}
```

Notes:

- This can subsume existing list/show/reload/create/edit/approve tools for LLM-facing use.
- Existing granular tools can remain as compatibility/advanced tools.

---

## 4.5 `pam_doctor`

Purpose:

> Thorough diagnostics for registry, runtime, storage, policy, sessions, daemon, workflows, and UI.

Suggested schema:

```ts
{
  scope?:
    | "all"
    | "registry"
    | "agent"
    | "workflow"
    | "policy"
    | "storage"
    | "runtime"
    | "daemon"
    | "sessions"
    | "artifacts"
    | "audit"
    | "ui";

  id?: string;
  fix?: "none" | "safe";
  format?: "summary" | "detailed" | "json";
}
```

More detail in section 11.

---

## 4.6 `pam_artifacts`

Purpose:

> Support/debug tool for refs, audit, schemas, and session evidence.

Suggested schema:

```ts
{
  action:
    | "read-ref"
    | "validate-ref"
    | "query-artifact"
    | "audit"
    | "schema-validate"
    | "session-search"
    | "session-excerpt";

  ref?: unknown;
  refs?: unknown[];
  artifact?: unknown;
  path?: string;
  query?: string;
  id?: string;
  maxBytes?: number;
}
```

This is less central, but useful to compress the evidence/debugging surface.

---

# 5. Tool-surface modes

Add a configuration concept:

```ts
type PamToolSurface = "compact" | "full" | "both";
```

Suggested behavior:

## `compact`

Register or expose prompt guidance primarily for:

- `pam_run`
- `pam_flow`
- `pam_jobs`
- `pam_registry`
- `pam_doctor`
- `pam_artifacts`

Granular tools may be hidden if Pi supports hiding, or registered with reduced prompt snippets if not.

## `full`

Current behavior.

## `both`

Default during migration.

Register both compact and granular tools, but prompt guidance says:

- use compact tools for normal work
- use granular tools for debugging/advanced exact control

Recommended rollout:

1. Start with `both`.
2. Update docs/skills to prefer compact.
3. Later consider making `compact` default.

---

# 6. Natural language to TypeScript workflows

You specified:

- everything should be TypeScript
- ad hoc should use an LLM to convert natural language to TypeScript
- no separate layer-2 manifest format

Agreed.

## 6.1 Workflow forms

There should be two workflow paths.

### 6.1.1 Ephemeral TypeScript workflow

For one-off orchestration.

Example user intent:

```text
Run agent A and B in parallel on this task, then ask C to synthesize their results.
```

Compiled to TypeScript:

```ts
export default async function run(ctx: PamAdhocWorkflowContext) {
  const reviews = await ctx.flow.parallel({
    a: ctx.flow.call("agent-a", { task: ctx.input.task }),
    b: ctx.flow.call("agent-b", { task: ctx.input.task }),
  }, { mode: "settled", maxConcurrency: 2 });

  return await ctx.flow.call("agent-c", {
    task: "Synthesize these results.",
    results: reviews,
  });
}
```

This is not saved as a registry definition unless requested.

### 6.1.2 Durable composite-agent draft

For reusable workflows.

Compiled to:

```ts
import { defineCompositeAgent, z } from "@oneopane/persistent-agent-mesh";

export default defineCompositeAgent({
  id: "generated-workflow-name",
  description: "...",
  input: z.object({ task: z.string() }),
  output: z.object({ summary: z.string() }),
  async run(ctx) {
    // generated flow code
  },
});
```

Then stored via existing draft/approval lifecycle.

---

## 6.2 Safety model for generated TypeScript

Generated TypeScript is code. It must be treated carefully.

Recommended design:

### Ephemeral workflows use a constrained TS subset

Allowed:

- `export default async function run(ctx) { ... }`
- `ctx.flow.call`
- `ctx.flow.spawn`
- `ctx.flow.await`
- `ctx.flow.parallel`
- `ctx.flow.chain`
- `ctx.flow.loop`
- `ctx.flow.send`
- local variables
- simple conditionals
- simple array/object transformations
- bounded loops only through `ctx.flow.loop`

Disallowed:

- arbitrary imports
- filesystem APIs
- network APIs
- `child_process`
- dynamic `eval`
- `Function`
- unbounded `while`
- direct process/env access
- direct Node globals
- arbitrary package imports

Implementation choices:

1. Static AST validation using TypeScript compiler API.
2. Execute in a constrained runner that provides only `ctx`.
3. Enforce timeout and budget.
4. Record generated source hash in PAM events.
5. Record validation report in artifacts/manifests.

### Durable workflows use existing approval model

Generated composite agents are drafts.

They require explicit approval before execution, matching PAM’s current governance model.

---

## 6.3 Compiler flow

For `pam_flow({ mode: "natural", action: "preview" })`:

1. Gather registry summary:
   - available agents
   - their descriptions
   - input schemas
   - output schemas
   - policies
2. Build a bounded compiler prompt.
3. Ask model to produce TypeScript only.
4. Parse generated source.
5. Static validate allowed subset.
6. Typecheck if possible.
7. Extract workflow summary:
   - agents used
   - policies used
   - flow shape
   - background behavior
8. Return preview.

For `action: "run"`:

1. If natural spec has not been previewed, compile and validate.
2. Run only if validation passes.
3. Execute through `createFlow`.
4. Persist events/results as normal PAM records.

For `action: "draft"`:

1. Compile as `defineCompositeAgent`.
2. Validate registry module.
3. Create draft revision.
4. Return draft ID and approval instructions.

---

# 7. Human commands

Commands should be PAM-native and compact.

## 7.1 Proposed commands

```text
/pam run <natural language or target/task>
/pam flow <natural language workflow spec>
/pam flow preview <natural language workflow spec>
/pam flow draft <natural language workflow spec>
/pam jobs
/pam status <id>
/pam await <id>
/pam stop <id>
/pam resume <id> -- <message>
/pam registry
/pam route
/pam reload
/pam doctor
/pam doctor <scope>
```

## 7.2 Command semantics

Unlike pi-subagents, commands do not need to encode everything in custom syntax.

The preferred UX is:

```text
/pam flow preview Run reviewer and tester in parallel, then synthesize with architect.
```

The system compiles natural language to TypeScript and previews the generated workflow.

For simple run:

```text
/pam run Ask reviewer to inspect the current diff for correctness.
```

The system may:

1. infer target if obvious,
2. ask for clarification if ambiguous,
3. or route via `pam_route_agents`.

---

# 8. Compact progress/result UX

PAM has deep observability. It needs a simpler live execution view.

## 8.1 Desired live rendering

Example:

```text
PAM workflow: generated-parallel-review
run=run_123

✓ prepare       1s     generated workflow
● reviewer-a    38s    tool=read src/api.ts
● reviewer-b    34s    tool=bash bun test
○ synthesize    waiting

Latest: reviewer-b started tool bash
```

## 8.2 Data source

Use existing PAM progress events and durable records:

- invocation progress events
- run/task status
- SDK events
- manifests
- session refs
- flow graph node status

## 8.3 Renderer output

Compact by default:

- workflow/run name
- hierarchy
- status
- latest meaningful activity
- refs

Expandable details:

- run ID
- invocation IDs
- task IDs
- manifest refs
- session refs
- structured output
- policy trace refs

---

# 9. PAM-native supervisor/attention behavior

pi-subagents has strong parent/child ergonomics around “child needs attention.”

PAM should implement this natively.

## 9.1 Attention event types

Suggested:

```ts
type PamAttentionKind =
  | "need_decision"
  | "blocked"
  | "progress_update"
  | "assumption_risk"
  | "needs_artifact"
  | "tool_failure_loop"
  | "long_running"
  | "stale";
```

## 9.2 Behavior

A child invocation can create an attention item linked to:

- run ID
- task ID
- invocation ID
- agent ID
- session ref
- manifest ref

The parent/user can:

- inspect
- reply
- resume
- interrupt
- acknowledge

Backed by existing PAM messages plus new projection helpers.

---

# 10. Artifact/output ergonomics

Add user-friendly options to compact surfaces:

```ts
{
  output?: string;
  outputMode?: "inline" | "file-only";
  maxOutputBytes?: number;
  includeProgress?: boolean;
  artifactBundle?: boolean;
}
```

Behavior:

- `output`: writes final result to a PAM artifact/file.
- `file-only`: returns compact ref, not full output.
- `artifactBundle`: persists input, generated TS, validation report, result, progress summary, manifest refs.

This should use PAM artifact refs, not pi-subagents artifact format.

---

# 11. PAM Doctor design

`pam_doctor` should be a comprehensive readiness diagnostic.

Scopes:

- `registry`
- `agent`
- `workflow`
- `policy`
- `storage`
- `runtime`
- `daemon`
- `sessions`
- `artifacts`
- `audit`
- `ui`
- `all`

Each diagnostic item should include:

```ts
{
  id: string;
  severity: "ok" | "info" | "warning" | "error";
  title: string;
  detail: string;
  evidence?: unknown;
  recommendedFix?: string;
  safeFixAvailable?: boolean;
}
```

Doctor should answer:

> “Can PAM safely and successfully perform the requested orchestration right now?”

Examples:

- registry loads?
- agents resolve?
- active revisions approved?
- policies resolve?
- tool gate active?
- store writable?
- manifests writable?
- event log appendable?
- daemon reachable?
- background invocations stale?
- session binding available?
- structured output tool available?
- generated workflow valid?
- UI renderers registered?

---

# 12. Integration architecture

## 12.1 New modules

Suggested module layout:

```text
src/facade/
  registerFacadeTools.ts
  schemas.ts
  runFacade.ts
  jobsFacade.ts
  registryFacade.ts
  artifactsFacade.ts

src/workflows/
  types.ts
  naturalCompiler.ts
  tsValidator.ts
  tsRunner.ts
  draftComposite.ts
  preview.ts
  prompts.ts

src/doctor/
  types.ts
  index.ts
  registryDoctor.ts
  agentDoctor.ts
  workflowDoctor.ts
  policyDoctor.ts
  storageDoctor.ts
  runtimeDoctor.ts
  daemonDoctor.ts
  sessionDoctor.ts
  artifactDoctor.ts
  auditDoctor.ts
  uiDoctor.ts
```

## 12.2 Existing modules to integrate with

- `index.ts`
- `src/registerCoreTools.ts`
- `src/registerOpsTools.ts`
- `src/registerUi.ts`
- `src/services/*`
- `src/flow.ts`
- `src/store.ts`
- `src/core/runtime/*`
- `src/core/registry/*`
- `src/sdk/*`
- `src/ui/renderers.ts`
- `resources/skills/pam-orchestration/SKILL.md`
- `README.md`
- `docs/*`

