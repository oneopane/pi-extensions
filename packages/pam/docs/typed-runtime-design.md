# Updated PAM design proposal

## 1. Core direction

PAM should become a **typed, durable, role-neutral TypeScript agent runtime and composition SDK** built on top of Pi's native SDK sessions.

PAM core should provide:

- Typed agent definitions
- Typed composite agents
- Durable invocation/run/task records
- Invocation manifests with rendered prompt snapshots for every invocation
- Agent definition revision/evolution tracking
- Explicit invocation policies and capability policies
- Structured output capture and validation
- A native composition/flow algebra
- Progress/event streaming for long-running execution
- Public execution objects via `.start()`; future background APIs kept internal or experimental until implemented
- Trusted-local runtime loading of TypeScript agents
- Basic single-user safeguards

PAM core should **not** provide:

- Semantic roles like `worker`, `validator`, `planner`, `reviewer`, etc.
- Built-in composite workflows like `validate_work`
- Markdown agent compatibility
- First-class generated prompt fragments in the initial design

The current built-in workflow/tool surface should be treated as compatibility/migration surface only:

```ts
pam_validate_work
pam_chain_agents
pam_run_parallel
```

The current hardcoded role list should be removed from core:

```ts
KNOWN_AGENT_ROLES = new Set([
  "scout",
  "worker",
  "validator",
  "oracle",
  "planner",
  "researcher",
  "reviewer",
]);
```

Roles and reusable workflows can still exist, but only as userspace convention packages, not kernel concepts.

---

## 2. Hard invariants

The revised design should be evaluated against these invariants:

1. **Every composable agent is a typed TypeScript agent.**
2. **Every invocation has a durable invocation manifest, including rendered prompt snapshots and rendered tool/model/policy configuration.**
3. **Every invocation records agent revision, agent definition hash, policy, input hash, structured output, usage, trace, session/thread refs, and tool activity.**
4. **Composition is userspace TypeScript over a small durable algebra.**
5. **Core has no semantic roles; roles live in libraries/conventions.**
6. **Runtime-created agents are explicit agent definitions created through `create_agent` / `edit_agent`, not invisible generated prompt fragments.**
7. **TypeScript agents are trusted code. Loading an agent is equivalent to running project code.**
8. **Markdown agents are not part of the new typed runtime.**

---

## 3. Design principles

### 3.1 Role neutrality

Core should treat all agent IDs equally.

This:

```ts
flow.call("validator", input)
```

and this:

```ts
flow.call("banana", input)
```

should behave the same unless an agent definition or durable agent record exists.

Core should not special-case any agent name.

### 3.2 Agents and programs are distinct units of behavior

The first-class unit of generated or specialized agent capability should be an agent definition/revision, not a generated prompt fragment.

If a task needs a reusable agent capability, a meta-agent can create or edit an agent through explicit tools:

```ts
create_agent(...)
edit_agent(...)
```

This keeps reusable model behavior inspectable, versioned, executable, and durable at the agent level.

Do not use agent definitions as a catch-all for orchestration. If the task is a loop controller, fanout, review/test cycle, Ralph-like iteration, RLM workspace, or other control-flow behavior, represent it as a durable **program** over ProgramRun/NodeRun primitives or userspace standard behaviors. Do not introduce a separate first-class workflow concept.

### 3.3 Composition over built-ins

Core should expose primitives for composition, but not pre-bake workflows.

A review loop, planner/implementer/reviewer flow, migration specialist, or multi-scout fanout should be a durable program, TypeScript composite, or userspace package rather than a kernel-special-cased role.

### 3.4 Typed from the start

Skip an untyped V1.

Typed input and typed output are foundational. Introducing them later would force a rewrite of agent definitions and workflows.

### 3.5 Use Pi SDK; do not reinvent Pi

Pi already provides:

- `createAgentSession`
- `SessionManager`
- `AgentSessionRuntime`
- `DefaultResourceLoader`
- custom system prompt overrides
- tool/custom tool registration
- session events
- structured-output-capable terminating tools

PAM should wrap these with typed registry/composition/durability semantics.

### 3.6 Trusted local runtime

Initial PAM TypeScript loading is trusted local execution.

Docs/API should explicitly say:

> Loading a PAM TypeScript agent or trusted TypeScript program is equivalent to running project code.

Initial safety should include:

- recursion/depth limits
- loop iteration limits
- max fanout/concurrency
- timeout limits
- prompt/context size limits
- broad catastrophic tool blocks, such as `rm -rf /`
- `.env`/secret-file write blocks
- explicit approval for newly created or modified agents before use, when created by another agent

Initial safety should not include:

- full sandboxing
- signed agents
- multi-user permissions
- network/filesystem ACLs
- production-grade plugin security

---

## 4. Target architecture

```text
Pi SDK
  createAgentSession, ResourceLoader, tools, sessions, events

PAM runtime core
  registry, store, durable runs, typed call execution, reports, agent revisions

PAM SDK
  defineAgent, defineCompositeAgent, definePolicy, definePrompt, flow algebra

Userspace
  .pi/pam/agents/*.ts
  .pi/pam/prompts/*.ts
  .pi/pam/programs/*.ts
  .pi/pam/policies/*.ts
```

### 4.1 PAM owns

- TypeScript agent module format
- Agent registry and discovery
- Agent revision/evolution model
- Agent creation/editing tools
- Prompt snippet registry
- Typed input/output validation
- Structured output capture and validation
- Policy and capability declarations
- Native composition/flow algebra
- Durable call graph metadata
- Run/task/invocation/event records
- Invocation manifests with rendered prompt snapshots and rendered tool/policy/model config
- Artifact and evidence references
- Runtime reload/approval flow for newly created agents

### 4.2 Pi owns

- Actual model invocation
- Tool execution
- Session files
- Prompting and streaming
- Model/auth/settings infrastructure
- Extension loading
- Session runtime operations

---

## 5. Proposed file layout

Project-local:

```text
.pi/pam/
  agents/
    implementer.ts
    reviewer.ts
    migration-specialist.ts

  prompts/
    repo-style.ts
    evidence-discipline.ts

  workflows/
    reviewed-implementation.ts

  policies/
    read-only.ts
    repo-edit.ts

  pam.config.ts
```

Global:

```text
~/.pi/agent/pam/
  agents/
  prompts/
  workflows/
  policies/
  state.json
  events.jsonl
  invocations/
  reports/
  prompt-snapshots/
  agent-revisions/
```

PAM should support both global and project-local definitions.

Project-local definitions are trusted project code. If created by an agent, they should require explicit approval before execution.

---

## 6. SDK overview

The public SDK should look roughly like:

```ts
import {
  defineAgent,
  defineCompositeAgent,
  definePolicy,
  definePrompt,

  createFlow,
  flow,

  prompt,
  artifact,

  z,
} from "@pam/sdk";
```

The SDK should expose Zod-style ergonomics, while internally supporting conversion to JSON Schema / TypeBox for Pi tool schemas.

---

## 7. Agent definitions

### 7.1 Normal typed agent

```ts
import { defineAgent, prompt, z } from "@pam/sdk";

export default defineAgent({
  id: "repo-summarizer",

  description: "Summarizes repository structure and architecture.",

  input: z.object({
    task: z.string(),
    focus: z.string().optional(),
  }),

  output: z.object({
    summary: z.string(),
    importantFiles: z.array(z.string()),
    uncertainties: z.array(z.string()),
  }),

  defaults: {
    policy: "read-only",
    model: "default",
    thinkingLevel: "off",
  },

  system: prompt.compose([
    prompt.text("You are a precise repository summarizer."),
    prompt.ref("concise-writing"),
    prompt.ref("evidence-discipline"),
  ]),

  async task(ctx) {
    return `
Task:
${ctx.input.task}

Focus:
${ctx.input.focus ?? "General architecture"}
`;
  },
});
```

### 7.2 Key fields

```ts
defineAgent({
  id,
  description,

  input,
  output,

  defaults: {
    policy,
    model,
    thinkingLevel,
    limits,
  },

  system,
  task,
});
```

Agent definitions describe:

- what the agent is
- its typed input contract
- its typed output contract
- its default prompt posture
- its default policy/model posture

They should not describe every possible invocation override.

---

## 8. Policies and capabilities

Agent definition and invocation policy must be separate.

An agent definition says:

- this is what I am
- this is my input/output contract
- this is my default prompt/tool/model posture

An invocation policy says:

- this time, run cheaper/slower/read-only/editing-capable
- this time, use this budget/fanout/timeout/tool posture

### 8.1 Policy definition

```ts
import { definePolicy } from "@pam/sdk";

export default definePolicy({
  id: "repo-edit",

  description: "Allow reading and editing repository files, but no shell.",

  tools: {
    allow: ["read", "grep", "find", "ls", "edit", "write"],
    deny: ["bash"],
  },

  filesystem: {
    readRoots: ["<cwd>"],
    writeRoots: ["<cwd>"],
    denyGlobs: [".env", "**/.env", "**/secrets/**"],
  },

  limits: {
    timeoutMs: 600_000,
    maxPromptBytes: 128_000,
    maxToolCalls: 100,
  },
});
```

### 8.2 Recommended named policy vocabulary

Initial convention policies:

```ts
"no-tools"
"read-only"
"repo-edit"
"shell-limited"
"full-local"
```

These are conventions, not roles.

### 8.3 Invocation policy use

Common path:

```ts
await flow.call("reviewer", { task });
```

With explicit policy:

```ts
await flow.call("reviewer", { task }).withPolicy("read-only").run();
```

Or:

```ts
await flow.call("reviewer", { task }, {
  policy: "cheap-read-only",
});
```

The important point: the default ergonomic path remains narrow, while advanced configuration is explicit.

---

## 9. Native flow algebra

The composition API should make context, sessions, execution state, observability, errors, and future background execution feel native.

Avoid treating session/context behavior as a bolted-on `sessionPolicy` patch.

The core abstraction should be a **flow**.

A flow owns:

- execution identity
- invocation lineage
- typed state handoff
- event stream
- durable trace
- default policy scope
- thread/fork semantics
- public execution objects with event streams
- internal/experimental background handle types for future async execution

### 9.1 Basic call

```ts
const result = await flow.call("repo-summarizer", {
  task: "Explain this repository",
});

result.output.summary;
```

Common `call()` should stay narrow:

```ts
flow.call(agentId, input)
```

Advanced configuration should be opt-in:

```ts
await flow.call("reviewer", input)
  .withPolicy("read-only")
  .withArtifacts([artifactRef])
  .timeout(300_000)
  .run();
```

### 9.2 Typed result

```ts
type CallResult<T> = {
  status:
    | "succeeded"
    | "failed"
    | "blocked"
    | "timeout"
    | "cancelled"
    | "output_invalid";

  output?: T;

  error?: {
    kind: string;
    message: string;
    retryable: boolean;
  };

  invocationId: string;
  runId: string;
  traceRef: string;
  sessionRef?: AgentSessionRef;
  usage?: Usage;
};
```

### 9.3 Chain builder

Prefer builder-style chain over object-literal chain because it is clearer and more typeable.

```ts
const result = await flow.chain()
  .step("plan", () =>
    flow.call("planner", { task })
  )
  .step("implementation", s =>
    flow.call("implementer", {
      task,
      plan: s.plan.output,
    })
  )
  .step("review", s =>
    flow.call("reviewer", {
      task,
      implementation: s.implementation.output,
    })
  )
  .run();

result.plan.output;
result.implementation.output;
result.review.output;
```

### 9.4 Parallel

```ts
const result = await flow.parallel({
  api: flow.call("api-scout", { task }),
  db: flow.call("db-scout", { task }),
  ui: flow.call("ui-scout", { task }),
}, {
  maxConcurrency: 3,
  mode: "settled",
});
```

Parallel modes:

```ts
"all"      // fail if any child fails
"settled"  // collect successes and failures
"race"     // first successful result
"quorum"   // require N successes
```

### 9.5 Loop

```ts
const result = await flow.loop({
  maxIterations: 3,

  body: iteration =>
    flow.chain()
      .step("implementation", () =>
        flow.call("implementer", {
          task,
          previousReview: iteration.previous?.review?.output,
        })
      )
      .step("review", s =>
        flow.call("reviewer", {
          task,
          implementation: s.implementation.output,
        })
      )
      .run(),

  until: r => r.review.output?.approved === true,
});
```

Loop return:

```ts
{
  status: "succeeded" | "exhausted" | "failed" | "blocked";
  iterations: number;
  history: IterationResult[];
  last?: IterationResult;
}
```

### 9.6 Threads and forks

Typed state handoff should be the default. Full transcript/session accumulation should be explicit and native.

Default:

```ts
const impl = await flow.call("implementer", { task });
const review = await flow.call("reviewer", {
  task,
  implementation: impl.output,
});
```

This should create isolated child invocations and pass typed output, not silently reuse the same growing model context.

When conversational continuity is desired:

```ts
const thread = flow.thread("review-loop");

const impl = await thread.call("implementer", { task });
const review = await thread.call("reviewer", {
  task,
  implementation: impl.output,
});
```

When branching is desired:

```ts
const fork = flow.forkFrom(impl);

const retry = await fork.call("implementer", {
  task,
  reviewNotes: review.output.issues,
});
```

`thread` and `fork` are the user-facing abstractions. Pi sessions are an implementation detail behind them.

---

## 10. Execution objects, streaming, cancellation, and future async/background agents

Long-running flows need progress visibility, and future PAM will support async/background agents. The initial SDK should be designed around execution objects now, but should not expose a large stable background API before real background execution exists.

### 10.1 Synchronous sugar

```ts
const result = await flow.call("reviewer", input);
```

### 10.2 Public execution object form

```ts
const exec = flow.call("reviewer", input).start();

for await (const event of exec.events) {
  console.log(event.type, event.invocationId);
}

const result = await exec.result;
```

The initial stable public async surface should be limited to:

```ts
.start()
exec.events
exec.result
exec.cancel()
```

### 10.3 Cancellation semantics

Cancellation should be defined early because `.start()` plus event streaming creates a natural need to stop active work.

Initial cancellation semantics should be **best-effort**, not transactional rollback:

1. Abort the active Pi session prompt if Pi/tool support allows it.
2. Mark the active invocation as `cancelled`.
3. Prevent future child invocations in the same flow.
4. Preserve already-completed child invocations as completed.
5. Do not promise rollback of file edits or tool side effects.
6. Tool calls already in progress may or may not stop depending on Pi/tool support.

```ts
const exec = flow.call("reviewer", input).start();
await exec.cancel();
```

### 10.4 Future background APIs

Do not expose the full future background API as stable public SDK surface yet:

```ts
submit
background
await
resume
subscribe
```

These should be internal types or live behind an explicitly unstable namespace such as:

```ts
pam.experimental.background(...)
pam.experimental.resume(...)
pam.experimental.subscribe(...)
```

If exposed experimentally before implementation, they should throw explicit not-implemented errors. Keeping them out of the stable SDK avoids surface-area debt while still shaping the runtime around execution objects that can later support real background agents.

---

## 11. Error handling and resiliency

Algebra operations should produce durable result objects. They should not rely on uncontrolled JavaScript exceptions for normal agent failure.

### 11.1 Retry

```ts
const result = await flow.call("reviewer", input)
  .retry({
    attempts: 2,
    on: ["timeout", "rate_limit", "output_invalid"],
  })
  .run();
```

### 11.2 Fallback

```ts
const result = await flow.call("db-scout", input)
  .fallback({
    summary: "DB scout unavailable.",
    findings: [],
  })
  .run();
```

### 11.3 Parallel partial failure

```ts
const result = await flow.parallel({
  api: flow.call("api-scout", input),
  db: flow.call("db-scout", input),
}, {
  mode: "settled",
});

if (result.db.status === "failed") {
  // Still inspect result.api
}
```

---

## 12. Composite agents

Composite agents are agents. They have typed input, typed output, revisions, hashes, defaults, policies, trust origin, approval status, invocation manifests, and durable outputs just like normal model-backed agents.

The difference is executor shape: a normal agent compiles to one model invocation, while a composite agent runs TypeScript orchestration over the flow algebra.

```ts
import { defineCompositeAgent, z } from "@pam/sdk";

export default defineCompositeAgent({
  id: "implement-with-review",

  description: "Implements a task, reviews it, and retries if needed.",

  input: z.object({
    task: z.string(),
  }),

  output: z.object({
    approved: z.boolean(),
    summary: z.string(),
    attempts: z.number(),
  }),

  async run(ctx) {
    const result = await ctx.flow.loop({
      maxIterations: 3,

      body: iteration =>
        ctx.flow.chain()
          .step("implementation", () =>
            ctx.flow.call("implementer", {
              task: ctx.input.task,
              previousReview: iteration.previous?.review?.output,
            })
          )
          .step("review", s =>
            ctx.flow.call("reviewer", {
              task: ctx.input.task,
              implementation: s.implementation.output,
            })
          )
          .run(),

      until: r => r.review.output?.approved === true,
    });

    return {
      approved: result.last?.review.output?.approved ?? false,
      summary: result.last?.review.output?.summary ?? "No successful review.",
      attempts: result.iterations,
    };
  },
});
```

This replaces `pam_validate_work` without core knowing about workers or validators.

A composite invocation should additionally record composite-specific metadata:

```ts
{
  compositeAgentRevision: string;
  childInvocationIds: string[];
  flowGraph: FlowGraphSnapshot;
  finalOutput: unknown;
}
```

This ensures composite agents are reproducible/auditable as first-class agents, not merely inferred from child calls.

---

## 13. Prompt algebra

Prompt composition remains valuable, but prompt generation is deferred.

### 13.1 Prompt definitions

```ts
import { definePrompt } from "@pam/sdk";

export default definePrompt({
  id: "repo-style",
  description: "Repository coding style rules.",
  tags: ["style", "repo"],

  content: `
Prefer small, focused modules.
Use explicit error handling.
Do not make unsupported claims.
`,
});
```

### 13.2 Prompt composition

```ts
prompt.compose([
  prompt.text("You are a careful implementation agent."),
  prompt.ref("repo-style"),
  prompt.ref("safe-editing"),
  prompt.template(ctx => `Task: ${ctx.input.task}`),
]);
```

### 13.3 Prompt primitives

```ts
prompt.text(text)
prompt.ref(id)
prompt.file(path)
prompt.template(ctx => string)
prompt.section(title, fragmentOrFragments)
prompt.compose(fragments)
prompt.when(predicate, fragment)
prompt.unless(predicate, fragment)
prompt.firstAvailable(fragments)
prompt.dedupe(fragments)
prompt.truncate(maxBytes, fragment)
prompt.map(items, renderItem)
prompt.join(fragments, separator)
```

### 13.4 Deferred: generated prompt fragments

Do not include this in the initial design:

```ts
prompt.generate(...)
```

Rationale:

- It creates a separate generated entity with complex provenance and invalidation.
- It risks invisible prompt mutation.
- It is less inspectable than creating/editing an agent.
- The same behavior can be achieved by a userspace meta-agent that creates or edits a specialized agent.

---

## 14. Meta-agent, `create_agent`, and `edit_agent`

Instead of generated prompt fragments, PAM should support explicit agent creation and evolution.

A userspace meta-agent can be responsible for designing specialized agents.

Potential convention package:

```ts
@pam/agents/agent-designer
@pam/tools/create-agent
@pam/tools/edit-agent
```

### 14.1 `create_agent`

Creates a new typed agent definition.

```ts
create_agent({
  id: "migration-reviewer",

  description: "Reviews migration work for API compatibility and test coverage.",

  persistence: "ephemeral", // or "saved"

  inputSchema,
  outputSchema,

  systemPrompt,
  taskTemplate,

  defaultPolicy: "read-only",

  labels: ["generated", "migration", "review"],

  rationale: "Needed a reviewer specialized for this migration task.",
});
```

Persistence modes:

```ts
"ephemeral" // durably recorded, scoped to this run/workflow by default
"saved"     // persisted in the registry for future use
```

Even ephemeral agents must be durably recorded so prior invocations remain explainable.

### 14.2 `edit_agent`

Creates a new revision of an existing agent. It should not mutate prior revisions in place.

```ts
edit_agent({
  agentId: "repo-reviewer",

  mode: "revise", // "revise" | "supersede" | "split"

  persistence: "saved",

  changes: {
    systemPrompt,
    inputSchema,
    outputSchema,
    defaultPolicy,
    description,
  },

  rationale: "Split UI review guidance from backend API review guidance.",
});
```

### 14.3 Agent revision records

```ts
{
  agentId: string;
  revisionId: string;
  previousRevisionId?: string;

  status: "draft" | "approved" | "active" | "archived";
  persistence: "ephemeral" | "saved";
  trustOrigin: "human-authored" | "agent-created" | "imported" | "project-local";

  mode?: "create" | "revise" | "supersede" | "split";
  supersedes?: string[];
  splitFrom?: string;

  createdByInvocationId?: string;
  createdByAgentId?: string;

  sourcePath?: string;
  sourceHash: string;

  rationale?: string;
  labels: string[];

  createdAt: string;
}
```

### 14.4 Approval model

For trusted local V1:

- Human-authored global agents can be trusted by location/config.
- Project-local agents are trusted project code, but should be visible as such.
- Agent-created agents should be `draft` until approved.
- Running a `draft` agent should fail unless the caller explicitly opts in or a human approves it.

Approval status and origin are separate facts. For example, an agent can be `agent-created` and `approved`, or `human-authored` and still `draft`. Do not conflate `status`, `persistence`, and `trustOrigin`.

---

## 15. Invocation manifests and rendered prompt snapshots

Rendered prompt snapshots are non-negotiable, but text prompts are not the whole rendered execution surface. The model also sees or is shaped by tool availability, tool schemas, model configuration, and policy-derived runtime configuration.

Every invocation should persist an **invocation manifest** describing exactly what execution surface was presented:

```ts
{
  invocationId,
  agentId,
  revisionId,
  agentDefinitionHash,

  renderedSystemPrompt: {
    path,
    sha256,
  },

  renderedTaskPrompt: {
    path,
    sha256,
  },

  promptFragmentRefs,
  promptFragmentHashes,

  availableTools,
  toolSchemasHash,
  toolPromptSnippetsHash,

  policyId,
  policyHash,
  policyRenderedConfig,

  modelConfig,
  modelProvider,
  modelId,

  inputHash,
  createdAt,
}
```

Why this matters:

- agent definitions change
- prompts change
- policies change
- tool schemas and tool prompt snippets change
- model/provider configuration changes
- meta-agents can create/edit agents
- successful and failed runs need to be explainable
- debugging requires reconstructing exactly what the model saw and what actions it was allowed to take

Current PAM already has `prompt-snapshots`; this should be upgraded into invocation-level manifests that include rendered prompts plus policy/tool/model configuration.

---

## 16. Structured output design

Typed agents should produce structured outputs from the beginning.

PAM can implement this by injecting a terminating final-output tool into the Pi session.

```ts
pam_final_output({
  ...agent.output.schema
})
```

The rendered system prompt should instruct:

```text
When finished, call pam_final_output with your final structured result.
Do not produce a final prose answer after calling it.
```

The tool returns:

```ts
{
  terminate: true,
  details: typedOutput,
}
```

PAM captures `details`, validates it, and stores it as typed output.

### 16.1 Failure taxonomy

Structured output failure should be explicit:

```ts
"model_never_called_final_tool"
"tool_payload_schema_invalid"
"tool_payload_semantically_invalid"
"tool_call_interrupted"
"multiple_final_outputs"
"text_after_final_output"
"repair_attempt_failed"
"timeout_before_final_output"
```

Suggested result shape:

```ts
{
  status: "output_invalid",
  failureKind: "tool_payload_schema_invalid",
  repairAttempts: 1,
  rawFinalToolPayload?: unknown,
  validationErrors?: string[],
}
```

Initial behavior:

```ts
structuredOutput: {
  required: true,
  maxRepairAttempts: 1,
}
```

---

## 17. Runtime registry and loading

### 17.1 Registry API

```ts
pam.registry.reload()
pam.registry.listAgents()
pam.registry.showAgent("agent-id")
pam.registry.listPrompts()
pam.registry.showPrompt("prompt-id")
pam.registry.listPolicies()
pam.registry.showPolicy("policy-id")
pam.registry.validate("agent-id")
pam.registry.approveRevision("revision-id")
```

### 17.2 Module loading

For trusted local V1:

- Load `.ts` modules with Bun/dynamic import.
- Add cache-busting query/hash for reload.
- Runtime-validate exported object shape.
- Require default exports initially.
- No sandbox initially.

Supported locations:

```text
.pi/pam/agents/*.ts
.pi/pam/prompts/*.ts
.pi/pam/policies/*.ts
~/.pi/agent/pam/agents/*.ts
~/.pi/agent/pam/prompts/*.ts
~/.pi/agent/pam/policies/*.ts
```

### 17.3 Agent module format

Initial version should require default exports:

```ts
export default defineAgent({ ... });
```

or:

```ts
export default defineCompositeAgent({ ... });
```

No named export discovery in the initial version.

---

## 18. Durable persistence model

Default root:

```text
~/.pi/agent/pam
```

Important files/directories:

```text
state.json
events.jsonl
agents/
agent-revisions/
invocations/
runs/
reports/
prompt-snapshots/
artifacts/
messages/
```

### 18.1 Durable records

PAM should persist:

- Agent definitions
- Agent revisions
- Agent definition hashes
- Agent creation/edit history
- Prompt fragment refs and hashes
- Invocation manifests with rendered prompt snapshots and rendered tool/policy/model config
- Calls/invocations
- Composition graph edges
- Run/task status
- Structured outputs
- Structured output validation failures
- Evidence refs
- Artifact refs
- Session/thread/fork refs
- Policy refs and hashes
- Usage/cost metadata
- Tool activity metadata

### 18.2 Session model

PAM should continue using normal Pi sessions internally, but user-facing composition should talk in terms of:

```ts
flow
thread
fork
invocation
```

rather than exposing raw session reuse policy in every call.

PAM stores:

```ts
{
  sessionId,
  sessionPath,
  sessionRoot,
  bindingStatus,
  interactable,
}
```

PAM should not create a private session system.

---

## 19. User-facing tools / commands

The Pi extension should expose a smaller role-neutral tool surface.

### 19.1 Core tools

```ts
pam_call_agent
pam_registry
pam_status
pam_run_show
pam_artifact
pam_session_search
pam_session_excerpt
pam_record_insight
```

### 19.2 New or revised tools

```ts
pam_reload_registry
pam_list_agents
pam_show_agent
pam_list_prompts
pam_show_prompt
pam_list_policies
pam_show_policy
pam_create_agent
pam_edit_agent
pam_approve_agent_revision
pam_run_composite
```

### 19.3 Async/background surface

Do not expose the full future background-agent tool/API surface as stable public API yet. Stable initial support should focus on execution objects and cancellation:

```ts
.start()
exec.events
exec.result
exec.cancel()
```

If background tools are needed before full implementation, keep them internal or explicitly experimental:

```ts
pam_experimental_submit_agent
pam_experimental_resume_agent
pam_experimental_subscribe_agent
```

Experimental background APIs should throw explicit not-implemented errors until real background execution exists.

### 19.4 Deprecate/remove

Deprecate or remove from core:

```ts
pam_validate_work
KNOWN_AGENT_ROLES behavior
```

Potentially keep `pam_chain_agents` and `pam_run_parallel` temporarily as compatibility wrappers, but the target design should express chain/parallel through the TypeScript flow SDK.

---

## 20. Convention packages

Core should have no semantic roles, but userspace packages can provide conventions.

Examples:

```ts
@pam/programs/review-loop
@pam/programs/planned-implementation
@pam/prompts/evidence-discipline
@pam/prompts/repo-style
@pam/agents/repo-implementer
@pam/agents/agent-designer
@pam/policies/read-only
@pam/policies/repo-edit
```

The distinction is:

> Roles are library conventions, not kernel concepts.

---

## 21. No Markdown agent support

The new typed runtime should not support Markdown agents.

Reasons:

- Markdown agents leak untyped behavior into composition.
- They complicate registry semantics.
- They create a second agent format.
- They weaken the typed-input/typed-output invariant.

If users want Markdown-like ergonomics, they can embed prompt text inside TypeScript:

```ts
export default defineAgent({
  id: "simple-reviewer",
  input,
  output,
  system: prompt.text(`
You are a careful reviewer.
Focus on correctness and evidence.
`),
});
```

---

## 22. Implementation phases

### Phase 1: Typed agent registry and invocation snapshots

- Add TypeScript agent definitions.
- Add registry discovery/loading.
- Add default export validation.
- Add agent revision records.
- Add typed input validation.
- Add invocation manifest snapshots with rendered prompts, tool schemas, policy config, and model config.
- Add policy definitions.
- Use Pi SDK `createAgentSession` for execution.

### Phase 2: Structured output runtime

- Inject `pam_final_output` terminating tool.
- Capture final typed output.
- Validate output schema.
- Add output repair attempt.
- Persist structured output failure taxonomy.

### Phase 3: Flow algebra

- Implement `flow.call`.
- Implement execution objects/events.
- Implement builder-style `chain`.
- Implement `parallel` modes.
- Implement `loop`.
- Implement native `thread`/`fork` abstractions over Pi sessions.
- Enforce depth/iteration/fanout/timeout limits.

### Phase 4: Agent creation/evolution tools

- Add `create_agent`.
- Add `edit_agent`.
- Add `approve_agent_revision`.
- Add ephemeral vs saved agent persistence.
- Add supersession/splitting metadata.
- Add convention `agent-designer` example.

### Phase 5: Execution objects and future async readiness

- Keep stable public async surface limited to `.start()`, `exec.events`, `exec.result`, and `exec.cancel()`.
- Define best-effort cancellation semantics.
- Define internal or experimental background handle types.
- If experimental background APIs are exposed, back them with explicit not-implemented errors.
- Ensure current execution object architecture can later support real background agents without expanding stable API prematurely.

### Phase 6: Migration cleanup

- Remove `KNOWN_AGENT_ROLES`.
- Deprecate/remove `pam_validate_work`.
- Replace current built-in chain/parallel tool guidance with SDK flow examples.
- Keep compatibility wrappers only if needed.

---

## 23. Current implementation implications

Current PAM already has useful foundations:

- durable store
- events JSONL
- runs/tasks/invocations
- artifacts and attachments
- prompt snapshot directory
- Pi SDK-backed dispatch
- basic policy gates
- session refs

But the current implementation has several gaps relative to this design:

1. `KNOWN_AGENT_ROLES` exists in `agent/extensions/pam/src/services/dispatch.ts` and should be removed.
2. `pam_validate_work` / `validateWorkService` are core workflow concepts and should be deprecated or moved to userspace.
3. Current calls are string-prompt based, not typed input/output based.
4. Current prompt snapshots are task/system snapshots, not complete invocation manifests with rendered prompts, tools, policy, and model config.
5. Current `ExecutionPolicy` is coarse and not fully enforced through Pi session tool configuration.
6. Current structured output capture is not implemented.
7. Current chain/parallel services are service-level tool workflows, not SDK/userland flow algebra.
8. Current `target: reuse` default may conflict with typed deterministic workflows unless wrapped behind native `flow/thread/fork` semantics.
9. Current async/enqueue behavior is explicitly deferred; the new SDK should reserve the architecture through execution objects, but avoid exposing a large stable background API before implementation.

---

## 24. Summary

The updated PAM design is:

> A trusted-local, role-neutral, typed TypeScript agent runtime and composition SDK over Pi sessions, where agents are versioned durable programs, invocations are fully reproducible through rendered prompt snapshots, composition is expressed through a native flow algebra, and generated/specialized behavior is represented by explicit agent creation/editing rather than invisible generated prompt fragments.

Core SDK surface:

```ts
defineAgent
defineCompositeAgent
definePolicy
definePrompt

flow.call
flow.chain
flow.parallel
flow.loop
flow.thread
flow.forkFrom

// Public execution object surface:
.start()
exec.events
exec.result
exec.cancel()

// Future background APIs remain internal or experimental until implemented.

prompt.text
prompt.ref
prompt.compose
prompt.template
prompt.when

create_agent
edit_agent
approve_agent_revision
```

Explicitly out of initial scope:

```ts
prompt.generate(...)
Markdown agents
built-in worker/validator/planner/reviewer roles
core validate_work workflow
production sandboxing
real background execution
```

This keeps the core small, durable, typed, and extensible while preserving room for future async/background agents and richer convention packages.
