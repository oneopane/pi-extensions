# Persistent Agent Mesh (PAM)

PAM is a Pi-native, typed, durable, role-neutral TypeScript agent runtime and composition SDK.

> **v1 Storage Backend Change**: New PAM stores now default to SQLite for better performance and concurrency. Existing JSON stores are automatically preserved. See "Store and sessions" below for migration options.

It provides:

- typed model-backed and composite agent definitions
- trusted-local TypeScript registry loading
- agent revision/evolution records
- durable runs, tasks, invocations, flow graphs, and events
- durable ProgramRun/NodeRun execution logs, checkpoints, budgets, context handles, observations, and session bindings
- invocation manifests with rendered prompt snapshots, policy/tool/model config, hashes, and input hashes
- enforceable invocation policies that affect actual Pi SDK tool configuration
- terminating `pam_final_output` structured-output capture for typed model-backed agents
- flow algebra: `call`, `chain`, `parallel`, `loop`, `thread`, and `fork`
- explicit scratchpads for one-off PAM-native multi-step orchestration, including scratchpad-local inline agents, that lower to ProgramRun/NodeRun/agent/invocation/session/observation events
- standard durable behaviors for generic `pamLoop` reducers, durable `pamWorklist` frontiers, Ralph-like profiles, recursive loops, and RLM workspaces
- public execution objects limited to `.start()`, `exec.events`, `exec.result`, and `exec.cancel()`

PAM core intentionally does **not** provide semantic roles, built-in `validate_work`, Markdown agents, or generated prompt-fragment APIs. Workflows and roles belong in user TypeScript agents/packages.

Optional starter packs can copy example userspace roles into a project-local `.pi/pam` registry, but they are explicit installs, not built-ins. Installing the packaged `starter` pack adds `scout`, `planner`, `worker`, `reviewer`, and `implement-with-review` TypeScript definitions under the target project; PAM remains role-neutral until a project chooses to install and reload those files.

## Trusted code boundary

Loading a PAM TypeScript definition is equivalent to running project code. Only load definitions from locations you trust:

- project-local: `.pi/pam/agents/*.ts`, `.pi/pam/prompts/*.ts`, `.pi/pam/policies/*.ts`
- global: `~/.pi/agent/pam/agents/*.ts`, `~/.pi/agent/pam/prompts/*.ts`, `~/.pi/agent/pam/policies/*.ts`

Agent-created or edited definitions are drafts until explicitly approved.

## Typed agent example

```ts
import { defineAgent, prompt, z } from "../src/sdk";

export default defineAgent({
  id: "repo-summarizer",
  description: "Summarizes repository structure and important files.",
  input: z.object({ task: z.string(), focus: z.optional(z.string()) }),
  output: z.object({
    summary: z.string(),
    importantFiles: z.array(z.string()),
    uncertainties: z.array(z.string()),
  }),
  defaults: { policy: "read-only", thinkingLevel: "off" },
  system: prompt.text("You are a precise repository summarizer."),
  task: ctx => `Task: ${ctx.input.task}\nFocus: ${ctx.input.focus ?? "general"}`,
});
```

## Policy example

```ts
import { definePolicy } from "../src/sdk";

export default definePolicy({
  id: "repo-edit-no-shell",
  description: "Allow repository reads and edits, but no shell.",
  tools: { allow: ["read", "grep", "find", "ls", "edit", "write"], deny: ["bash"] },
  filesystem: { readRoots: ["<cwd>"], writeRoots: ["<cwd>"], denyGlobs: [".env", "**/.env", "**/secrets/**"] },
  limits: { timeoutMs: 600_000, maxPromptBytes: 128_000, maxToolCalls: 100 },
});
```

Named policy conventions are `no-tools`, `read-only`, `verify`, `repo-edit`, `shell-limited`, and `full-local`. The `verify` policy is for validation/check agents: it allows `bash` plus read tools and blocks direct `edit`/`write` and common shell write forms by heuristic. It is not a sandbox boundary.

## Composite agent example

Composite agents are first-class agents: they have input/output schemas, revisions, manifests, child invocation IDs, flow graph refs, and validated structured outputs just like model-backed agents.

```ts
import { defineCompositeAgent, z } from "../src/sdk";

export default defineCompositeAgent({
  id: "implement-with-review",
  description: "Runs an implementer and reviewer in a bounded loop.",
  input: z.object({ task: z.string() }),
  output: z.object({ approved: z.boolean(), summary: z.string() }),
  defaults: { policy: "no-tools" },
  async run(ctx) {
    const loop = await ctx.flow.loop({
      maxIterations: 2,
      body: ({ previous }) => ctx.flow.chain()
        .step("implementation", () => ctx.flow.call("implementer", {
          task: ctx.input.task,
          previousReview: previous?.steps?.review?.output,
        }))
        .step("review", s => ctx.flow.call("reviewer", {
          task: ctx.input.task,
          implementation: s.implementation.output,
        }))
        .run(),
      until: r => r.steps.review.output?.approved === true,
    });
    return {
      approved: loop.status === "succeeded",
      summary: loop.last?.steps?.review?.output?.summary ?? "No review summary.",
    };
  },
});
```

## Flow SDK examples

```ts
import { createFlow } from "../src/sdk";

const flow = createFlow();

// Synchronous sugar
const summary = await flow.call("repo-summarizer", { task: "Explain the repo" });

// Builder path with explicit policy and timeout
const reviewed = await flow.call("reviewer", { task: "Review the diff" })
  .withPolicy("read-only")
  .timeout(300_000)
  .retry({ attempts: 1, on: ["timeout", "output_invalid"] })
  .run();

// Execution object surface
const exec = flow.call("repo-summarizer", { task: "Long summary" }).start();
for await (const event of exec.events) console.log(event.type, event.invocationId);
const result = await exec.result;

// Chain
const chain = await flow.chain()
  .step("plan", () => flow.call("planner", { task: "Plan migration" }))
  .step("review", s => flow.call("reviewer", { plan: s.plan.output }))
  .run();

// Parallel
const scouts = await flow.parallel({
  api: flow.call("api-scout", { task: "Inspect API" }),
  db: flow.call("db-scout", { task: "Inspect DB" }),
}, { mode: "settled", maxConcurrency: 2 });

// Thread and fork
const thread = flow.thread("review-loop");
const impl = await thread.call("implementer", { task: "Implement" });
const retry = await flow.forkFrom(impl).call("implementer", { task: "Retry", notes: impl.output });
```

Cancellation is best-effort: PAM marks active durable records as cancelled and prevents future child invocations, but it does not roll back tool/file side effects already completed by Pi.

## Durable standard behavior examples

Durable standard behaviors are exported from `src/sdk/index.ts` and lower to normal ProgramRun/NodeRun events. Prefer `pamLoop(...)` for linear reducer loops and `pamWorklist(...)` for dynamic frontier/decomposition work; Ralph and RLM are profile/compatibility layers.

```ts
import { createFlow, pamLoop, pamWorklist, runRalphLikeLoop, runRlmWorkspace } from "../src/sdk";
import { InMemoryPamExecutionLog, buildDurableExecutionIndex } from "../src/kernel";

const log = new InMemoryPamExecutionLog();
const flow = createFlow({ executionLog: log, flowId: "example-pam-loop" });

await pamLoop({
  flow,
  input: { queue: ["draft", "review"] },
  maxIterations: 2,
  initialState: ({ input }) => ({ queue: [...input.queue], done: [] as string[] }),
  next: ({ state }) => state.queue.length ? { kind: "item", item: state.queue[0] } : { kind: "done" },
  map: ({ item }) => ({ step: item }),
  run: ({ programInput }) => ({ status: "succeeded", output: programInput }),
  reduce: ({ state, result }) => ({ state: { queue: state.queue.slice(1), done: [...state.done, result.output.step] }, done: state.queue.length === 1 }),
});

await pamWorklist({
  flow: createFlow({ executionLog: log, flowId: "example-pam-worklist" }),
  input: { task: "Decompose docs work" },
  worklistId: "docs-worklist",
  maxItems: 3,
  maxFanout: 2,
  initialAccumulator: () => ({ processed: [] as string[] }),
  seed: ({ input }) => ({ itemId: "root", item: { prompt: input.task } }),
  map: ({ item }) => item.item,
  run: ({ item }) => ({ status: "succeeded", output: { expand: item.depth === 0 } }),
  expand: ({ result }) => ({ children: result.output?.expand ? [{ item: { prompt: "Update README" } }] : [] }),
  reduce: ({ accumulator, item }) => ({ accumulator: { processed: [...accumulator.processed, item.itemId] } }),
});

await runRalphLikeLoop({
  log,
  programRunId: "example-loop",
  task: { title: "Write a changelog" },
  initialState: { lines: [] as string[] },
  maxIterations: 2,
  step: ({ iteration, state }) => ({
    state: { lines: [...state.lines, `line ${iteration}`] },
    summary: `wrote line ${iteration}`,
    completed: iteration === 1,
  }),
});

await runRlmWorkspace({
  log,
  workspaceId: "docs-workspace",
  task: "Decompose docs work",
  maxDepth: 2,
  maxCalls: 3,
  maxFanout: 2,
  step: ({ item, contextHandleId }) => ({
    summary: `processed ${item.itemId}`,
    refs: [`contextHandle:${contextHandleId}`],
    childItems: item.depth === 0 ? [{ prompt: "Update README" }] : [],
  }),
});

const index = buildDurableExecutionIndex(await log.read({ eventTypePrefix: "pam." }));
```

See `examples/flows/durable-behaviors.ts` and `docs/durable-behaviors.md` for kernel, pamLoop, pamWorklist, Ralph-like loop, recursive loop, and RLM workspace examples.

## Compact LLM-facing tools

Prefer these tools for normal orchestration:

- `pam_run` — run one typed/composite/durable agent, sync or background.
- `pam_scratchpad` — preview/run explicit constrained TypeScript scratchpads for ad hoc multi-step work. `ctx.agent` calls existing PAM targets through `FlowRuntime.call`; `ctx.phase`/`ctx.log`/`ctx.evidence` become durable observations. Default policy is `read-only` unless set at the tool or call level. Scratchpad `mode` aliases are `read` → `read-only`, `verify` → `verify`, and `write` → `repo-edit`; explicit `policy` wins.
- `pam_flow` — preview/run/draft constrained TypeScript workflows; natural language requires a configured compiler and preview/approval before run.
- `pam_jobs` — compact v1 background lifecycle: `list`, `show`, `await`, `logs`, `cancel`, and `reconcile`. Detached runs expose `processJobRef`/process log refs for diagnostics, while PAM durable invocation/task/background state remains semantic truth. Cancellation is best-effort and does not roll back completed tool/file side effects; live resume/steering remains granular advanced behavior.
- `pam_registry_compact` — route/list/show/reload/validate typed definitions, plus explicit `list-starter-packs`/`install-starter-pack` for optional userspace templates.
- `pam_doctor` — read-only setup/runtime diagnostics with evidence-backed readiness slots.
- `pam_artifacts` — bounded refs, audits, schema checks, session evidence, and read-only `run-evidence` summaries.

Most compact facades return `details.contractVersion = "pam.compact.v1"` plus stable `tool`/`action` envelopes; `pam_scratchpad` returns its own `pam.scratchpad.v1` preview/run contract. Clients should depend on `details`, not human summary text or raw backend service fields. Background `pam_run`/`pam_jobs` results include process-axi diagnostic refs and bounded log previews when available. `pam_artifacts action=run-evidence` only summarizes refs already present in PAM durable state; it does not create jj snapshots, copy workflow artifacts, or persist new final-output snapshots. jj evidence and workflow-coupled artifact producers remain explicit deferred/not-ready fields until real bounded producers exist.

See `docs/compact-llm-api.md`, `docs/scratchpads.md`, and `docs/typescript-workflow-compiler.md`.

## `/pam:work` modes

`/pam:work` (also `/pam work`) is a role-neutral command wrapper over the compact PAM surfaces. It does not create built-in semantic roles; it routes to loaded typed agents, compact jobs, flows, or monitors:

- `route [request...]` — show loaded targets that could handle the request.
- `run <target> [task...]` — run a known typed/composite target synchronously.
- `background <target> [task...]` (or `bg`) — start a known target through PAM background execution.
- `flow preview|run|draft <spec>` — forward to the compact flow facade.
- `monitor [ref]` — open the latest or selected active PAM object.
- `jobs [list|show|await|logs|cancel|reconcile]` — forward to compact job lifecycle.
- `status` — show PAM status.

Examples:

```text
/pam:work route update the docs
/pam:work run repo-summarizer summarize this repository
/pam:work background implementer fix the bug --policy repo-edit
/pam work monitor run:run-123
```

## Public tools

Typed runtime tools:

- `pam_registry`
- `pam_reload_registry`
- `pam_list_agents`, `pam_show_agent`
- `pam_list_prompts`, `pam_show_prompt`
- `pam_list_policies`, `pam_show_policy`
- `pam_create_agent`, `pam_edit_agent`, `pam_approve_agent_revision`
- `pam_call_agent`, `pam_run_agent`, `pam_run_composite`

Granular compatibility/convenience tools remain available in full/advanced mode when exact control or debugging is needed:

- `pam_run_parallel`, `pam_chain_agents`
- `pam_send_message`, `pam_read_message`, `pam_ack_message`
- `pam_status`, `pam_queue`, `pam_run_show`, `pam_dispatch_task`
- `pam_audit`, `pam_artifact`, `pam_schema_validate`
- `pam_session_search`, `pam_session_excerpt`

`pam_validate_work` has been removed from the public core surface. Express review/validation loops as typed composite agents or userspace flow code.

## Feedback

PAM feedback surfaces are backed by the generic Improvement Kit extension/SDK:

- `/pam fb note|decision|list|annotate|find-session|think|protocol|iteration|oracle|parallel ...`
- model tool `feedback_record`

Feedback annotations, notes, decisions, protocol records, improvement candidates, and improvement proposals live only in the Improvement Kit store (`IMPROVEMENT_KIT_STORE_DIR`, default `agent/improvement-kit`). PAM MeshStore runtime state remains focused on PAM orchestration, agents, runs, tasks, policies, manifests, sessions, programs, and durable execution records.

Improvement proposals remain proposal-only until explicit approval; approval records metadata and does not automatically mutate prompts, skills, schemas, gates, runbooks, or source files.

## Agent evolution lifecycle

Use explicit tools/services instead of generated prompt fragments:

1. `pam_create_agent` creates a draft typed TypeScript agent revision.
2. `pam_edit_agent` creates a draft revision for an existing agent.
3. `pam_approve_agent_revision` activates a revision and makes it executable.

Drafts are durable saved revisions, inspectable by revision id, and do not execute as normal active agents until approved.

## Invocation manifests

Every invocation persists a manifest under `invocations/manifests/` with:

- invocation/run/task/agent IDs
- agent revision and definition hash
- rendered system/task prompt snapshot refs and hashes
- prompt fragment refs/hashes
- available tools and tool config hashes
- rendered policy config and policy hash
- model provider/id/config
- input hash

Reports and invocation records link back to the manifest.

## Store and sessions

PAM canonical metadata defaults to `~/.pi/agent/pam`:

**New stores (v1+) default to SQLite**:
- `pam.sqlite` - SQLite database with normalized runtime tables and event log
- `state.json` - (created only on demand, for migration/rollback)
- `events.jsonl` - (created only on demand, for migration/rollback)

**Existing JSON stores preserved**: If you have an existing `state.json` file, PAM will continue using the JSON backend for that store unless you:
1. Run `/pam sqlite migrate --backup <dir>` to migrate to SQLite, or
2. Set `PAM_STORE_BACKEND=sqlite` to force SQLite opt-in, or
3. Explicitly specify a SQLite path with `PAM_SQLITE_PATH`

**Configuration**:
```bash
# Use SQLite (new default for new stores)
PAM_STORE_BACKEND=sqlite

# Force JSON (backward compatibility)
PAM_STORE_BACKEND=json

# Auto-detect: SQLite if exists, else JSON (default when unset)
# For new stores: use SQLite
# For existing JSON stores: stay JSON unless migrated

# SQLite database path (default: ~/.pi/agent/pam/pam.sqlite)
PAM_SQLITE_PATH=~/.pi/agent/pam/pam.sqlite

# SQLite busy timeout in ms (default: 5000)
PAM_SQLITE_BUSY_TIMEOUT_MS=5000
```

**Migration**:
Use Pi commands to manage migration:
```
/pam sqlite status              # Check migration readiness
/pam sqlite migrate --backup <dir> # Migrate JSON to SQLite with backup
/pam sqlite verify              # Verify counts match
/pam sqlite export <dir>        # Export SQLite back to JSON (rollback)
```

See `docs/sqlite-default-migration.md` for detailed migration procedures.

Other directories:
- `agents/`
- `agent-revisions/`
- `messages/`
- `invocations/`
- `invocations/manifests/`
- report and artifact metadata

Pi conversation sessions remain normal Pi SDK sessions. PAM stores refs (`sessionId`, optional `sessionPath`/`sessionRoot`, binding status, interactable flag), not a private transcript store.

## Validation

```bash
cd ~/.pi/agent/extensions/pam
bun run test
PAM_FAKE_SDK_DISPATCH=1 bun run selftest
bun run lint:artifacts
```

The optional real SDK smoke requires operator opt-in:

```bash
PAM_REAL_SDK_EVENT_SMOKE=1 bun run smoke:real-sdk-events
```
