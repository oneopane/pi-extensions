# pi-dynamic-workflows

> Claude-Code-style dynamic workflows for [Pi](https://github.com/earendil-works/pi).

A Pi extension that adds a `workflow` tool. Instead of one assistant doing everything sequentially, the model writes a small JavaScript script that fans out the work across many isolated subagents, then synthesizes the results.

Great for codebase audits, multi-perspective review, large refactors, and fan-out research.

Inspired by Anthropic's [dynamic workflows in Claude Code](https://claude.com/blog/introducing-dynamic-workflows-in-claude-code).

## Install

```bash
pi install npm:pi-dynamic-workflows
# or from a local checkout
pi install /path/to/pi-dynamic-workflows
```

Then in Pi:

```text
/reload
```

That's it. The extension registers a `workflow` tool and activates it on session start.

The package also ships the workflow lifecycle prompts: `/implementation-plan`, `/workflow-from-plan`, and `/workflow-implement-plan`. They are installed and versioned with the runtime so generated plans/scripts use the same enforceable model, thinking-level, and tool-mode contract as the extension.

## Usage

Just ask Pi for a workflow in plain language:

```text
Run a workflow to inspect this repository and summarize the main modules.
```

The model will write a workflow script and call the `workflow` tool. Live progress shows up inline:

```text
◆ Workflow: inspect_project (3/3 done)
  ✓ Scan 1/1
    #1 ✓ repo inventory
  ✓ Analyze 2/2
    #2 ✓ source modules
    #3 ✓ final summary
```

Press `Esc` to cancel a running workflow. Active subagents are aborted and surfaced as skipped.

### Workflow dashboard

The dashboard server starts automatically when a workflow starts, and the live workflow box includes the dashboard URL and run id. Use `/workflows` or `/workflows:dashboard` to open the read-only browser dashboard for live and recent workflow runs. The view shows a sidebar of runs, run status/duration, phases, agents, durable loop actions, logs, live subagent session events, tool activity, and result previews.

Security/lifecycle notes:

- The server binds only to `127.0.0.1` and uses a random per-process query token for API and SSE access.
- It has no mutating endpoints; it is a monitor, not an approval or management UI.
- Run history is in-memory and current-process-only. Completed runs are retained with a bounded history and disappear when Pi exits.
- When no workflows are active and no dashboard browser is connected, the server shuts down after an idle timeout (`PI_WORKFLOW_DASHBOARD_IDLE_MS`, default 10 minutes).
- API payloads are preview/truncated for dashboard use. Prompts, logs, and results can still contain sensitive repository context, so avoid sharing dashboard URLs or browser history.
- On macOS `/workflows` asks the system to open the browser automatically; elsewhere it prints/notifies the URL. Workflow start only auto-opens the browser when `PI_WORKFLOW_DASHBOARD_AUTO_OPEN=1` or `true`.

## Workflow script shape

A workflow is plain JavaScript. The first statement must export literal metadata. `name` and `description` are required; `phases` is optional documentation for an expected outline. The live progress view is driven by `phase(...)` calls at runtime:

```js
export const meta = {
  name: 'inspect_project',
  description: 'Inspect a repository and summarize the main modules',
  phases: [
    { title: 'Scan' },
    { title: 'Analyze' },
  ],
}

phase('Scan')
const inventory = await agent('Inspect the repository structure.', {
  label: 'repo inventory',
})

phase('Analyze')
const summary = await agent(
  'Summarize the main modules from this inventory:\n' + inventory,
  { label: 'module summary' },
)

return { inventory, summary }
```

Phases are discovered as the script runs, so conditional and loop-created phases work naturally. If a branch is skipped, its phase does not show up as an empty progress row.

### Editor IntelliSense

Reusable workflow files can opt into editor hints for workflow globals:

```js
/// <reference types="pi-dynamic-workflows/workflow" />
```

This declares `agent`, `parallel`, `pipeline`, `loop`, `phase`, `log`, `artifacts`, `args`, `cwd`, and `budget` for TypeScript-aware editors.

### Available globals

| Global | Description |
| --- | --- |
| `agent(prompt, opts)` | Spawn a separately configured Pi subagent session. Returns its final text or, with `opts.schema`, a validated object. |
| `parallel(thunks)` | Run an array of `() => agent(...)` thunks concurrently. Results are returned in input order. |
| `pipeline(items, ...stages)` | Run each item through sequential stages while items fan out. Each stage receives `(prev, original, index)`. |
| `loop(spec)` | Run or resume a durable reducer/router loop persisted under `.pdw/loops/<safe-loop-key>/`. |
| `phase(title)` | Mark the current phase. Used for grouping in the live progress view. |
| `log(message)` | Append a workflow-level log line. |
| `artifacts` | Read-only run-scoped artifact API: `list()`, `read(ref)`, `summary()`, `manifestPath`, and `runDir`. |
| `args` | Optional JSON value passed in via the tool's `args` parameter. |
| `cwd`, `process.cwd()` | Current working directory for subagents. |
| `budget` | `{ total, spent(), remaining() }` token budget tracker. |

### Determinism rules

Workflow scripts run in a restricted Node `vm` context (not an OS/filesystem isolation boundary). The following script APIs are intentionally unavailable:

- `Date.now()`, `new Date()`
- `Math.random()`
- `require`, `import`, `fs`, network APIs
- spreads, computed keys, template interpolation, function calls inside `meta`

This keeps `meta` parseable, runs reproducible, and the script surface area small. Subagent capabilities remain governed by the selected tool mode; `verify` can run Bash and must not be treated as non-mutating.

### Structured subagent output

Pass a JSON Schema via `opts.schema` and the subagent will return a validated object:

```js
const finding = await agent('Find security-sensitive files.', {
  label: 'security scan',
  schema: {
    type: 'object',
    properties: {
      paths: { type: 'array', items: { type: 'string' } },
      reason: { type: 'string' },
    },
    required: ['paths', 'reason'],
  },
})
```

Under the hood this is a Pi `structured_output` tool with `terminate: true`, so the subagent ends on that call without an extra assistant turn.

### Durable direct agent artifacts and read reuse

Every direct `agent()` call is persisted to a run-scoped artifact directory. The production default is outside the repository (`~/.pi/workflows/artifacts`, or `PI_WORKFLOW_ARTIFACT_ROOT` when set), so workflow runs do not create VCS noise. Each run writes a manifest, prompt files, session/tool event JSONL, agent result files (`result.md` for text, `result.json` for structured values), and `workflow-result.json`.

Direct agents support these options:

```js
const inventory = await agent('Inspect the repository.', {
  key: 'repo-inventory',
  label: 'repo inventory',
  mode: 'read',
  reuse: 'auto',
})
```

- `key` is a stable identity for artifact paths and cache lookup; it defaults to the label/default label.
- `mode: 'read' | 'verify' | 'write'` selects a complete Pi session allowlist: read uses `find`, `grep`, `ls`, and `read`; verify also permits `bash`; write permits the standard coding tools. Unlisted startup or dynamically registered extension tools are excluded. Internally configured extension tools are admitted only when a versioned catalog classifies them for the selected mode and they are available; required unknown, unavailable, unclassified, mode-denied, or discovery-failed entries fail before launch. Catalog requirement IDs are internal profile/host configuration—not public `agent()` options or arbitrary tool grants. If mode is omitted, direct agents preserve legacy Pi tool/extension discovery behavior except that recursive `workflow` is always denied. Discovered skills remain instructions and cannot activate a denied tool.
- `executionProfile` is a descriptive command-layer label. When the host supplies an internal profile mapping, each unset model/thinking/mode dimension may inherit from it; the runtime never infers profile semantics from prompt text. `model` and `thinkingLevel` are resolved and forwarded to the direct Pi session. Valid thinking levels are `off`, `minimal`, `low`, `medium`, `high`, and `xhigh`. Explicit model requests require an available authenticated model; a model-reference thinking suffix cannot be combined with `thinkingLevel`.
- Resolution completes before artifact reservation/start, cache lookup, visible start events, or session creation. Artifacts distinguish the explicit request, selected profile/default/parent values, deterministic policy/tool surface and fingerprint, and the actual session model/thinking/tools. Read-cache identity includes those deterministic selected execution inputs. The environment fingerprint covers tool names, source labels, catalog version, and policy metadata; it does **not** hash extension implementation bytes, so a same-name/same-source implementation change is outside that fingerprint's guarantee.
- `reuse: 'off' | 'auto' | 'required'` defaults to `off`. Cache reuse is only attempted for `mode: 'read'`; write/verify agents are durable but are not reused. `required` fails the agent on a cache miss.

Read reuse is opt-in and keyed by workflow name, agent key, prompt, label/phase, schema, mode, normalized execution request, effective model/thinking/tool names, tool-policy/environment fingerprint, generated instructions, args hash, and cwd hash. It does not detect workspace changes or same-name/same-source implementation-byte changes, so stale read results are possible. Use it only for repeatable read-only fan-out where that risk is acceptable. Workflow reporting includes bounded duration and status/outcome data; normalized provider usage is omitted unless it is reliably available, and token-budget estimates are not presented as actual usage.

Workflow scripts can inspect their own run artifacts without arbitrary filesystem access:

```js
const refs = await artifacts.list()
const text = await artifacts.read('agents/001-repo-inventory/result.md')
const summary = await artifacts.summary()
log(`manifest: ${artifacts.manifestPath}`)
```

The final workflow tool response is compact: it includes artifact manifest/result refs and previews rather than embedding full intermediate agent results.

### Durable loops

`loop({ key, initialState, route, reduce, policy })` is a generic durable primitive for workflows that need resumable progress. The workflow script owns policy by routing from state to the next action and reducing events back into state. PDW owns persistence, validation, action execution, replay, and progress rendering.

Durable loop state requires literal metadata before the script runs:

```js
export const meta = {
  name: 'implementation_plan_loop',
  description: 'Run a resumable implementation-plan loop',
  durable: {
    loop: {
      stateVersion: 'v1',
      stateSchema: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['pending', 'done'] },
          summary: { type: 'string' },
        },
        required: ['status', 'summary'],
        additionalProperties: false,
      },
    },
  },
}

return await loop({
  key: 'implementation-plan',
  initialState: { status: 'pending', summary: '' },
  route(state) {
    if (state.status === 'done') {
      return { type: 'complete', result: { summary: state.summary } }
    }
    return {
      type: 'agent',
      key: 'extract-plan',
      kind: 'extract',
      mode: 'read',
      label: 'extract plan',
      prompt: 'Read docs/plans/current.md and summarize the implementation steps.',
      schema: {
        type: 'object',
        properties: { summary: { type: 'string' } },
        required: ['summary'],
        additionalProperties: false,
      },
    }
  },
  reduce(state, event) {
    if (event.type === 'agent.completed') {
      return { status: 'done', summary: event.result.summary }
    }
    return state
  },
  policy: { maxActions: 10 },
})
```

Loop contracts:

- `meta.durable.loop.stateVersion` is a non-empty string used for compatibility checks.
- `meta.durable.loop.stateSchema` is a JSON Schema object. `initialState`, persisted state, and every reducer output must match it.
- `route(state)` and `reduce(state, event)` must be synchronous and JSON-compatible. PDW does not persist callbacks; rerunning the script recreates them.
- MVP actions are `{ type: 'agent', ... }`, `{ type: 'complete', result }`, `{ type: 'blocked', reason, result? }`, and `{ type: 'failed', reason, result? }`.
- Agent action `kind` is an opaque user-defined string. PDW does not hardcode iteration kinds.
- Agent action `mode` chooses tools: `read` is read-only, `verify` adds `bash` for validation, and `write` uses the default coding tools. `verify` is not a hard non-mutating sandbox because shell commands can mutate files. Omission uses the same legacy discovery behavior as direct agents while still denying recursive `workflow`.
- Completed actions are reused when the same action key and action hash are routed again. The hash includes resolved execution provenance and the tool-policy/environment fingerprint, so changed prompt/schema/mode/kind/model/thinking/profile or effective tool policy fails loudly.
- Agent actions may set `model`, `thinkingLevel`, and descriptive `executionProfile`; they use the exact direct-agent preflight and actual-session runner. Resolution failure happens before an action-start record is written.
- Persisted pre-resolution action records remain readable, but they are not silently reused under the new resolved environment: completed records lacking mandatory execution provenance or carrying an incompatible action hash conflict loudly. Historical explicit modes retain their explicit meaning; omitted mode retains legacy discovery semantics. Incomplete `write` actions still block automatic continuation because side effects may be unknown; incomplete non-write actions may be safely retried with a newly persisted resolved identity. Store/manifest version and state-schema compatibility remain strict, while version-1 artifact/cache records tolerate additive non-identity fields.

Durable files live under:

```text
.pdw/loops/<safe-loop-key>/
  manifest.json
  events.jsonl
  state.json
  actions/<safe-action-key>.json
  results/<safe-action-key>.json
```

To resume, rerun the same workflow script. PDW loads state from disk and continues from the routed next action; it does not restore a JavaScript call stack.

MVP non-goals: approval gates, parallel loop actions, worktree isolation, SQLite/migrations, Ralph-specific objects, and exactly-once write side effects.

## How it works

```text
user prompt
  → Pi model writes a workflow script
  → workflow tool parses + runs script in a vm sandbox
  → script calls agent(), parallel(), pipeline(), or loop()
  → each agent action spawns an in-memory Pi subagent session
  → snapshots stream back as compact progress
  → final structured result returned to the parent assistant
```

Subagents run in fresh in-memory Pi sessions. Direct `agent()` uses the standard coding tools unless `mode` selects a tool profile; durable loop agent actions use the tool profile selected by their `mode`. Direct agent prompts/results are persisted as workflow artifacts, and read-mode direct agents can opt into cache reuse with `reuse`.

## Library modules

| File | Purpose |
| --- | --- |
| `src/workflow.ts` | AST-validated parser and sandboxed workflow runtime. |
| `src/workflow-tool.ts` | The Pi `workflow` tool, prompt guidelines, rendering, abort handling. |
| `src/artifacts.ts` | Run-scoped workflow artifact manifests, safe reads, result materialization, and read-agent cache records. |
| `src/run-registry.ts` | In-memory, bounded workflow run registry used by the dashboard. |
| `src/dashboard-server.ts` | Tokenized localhost read-only workflow dashboard and API/SSE server. |
| `src/agent.ts` | `WorkflowAgent`, an in-memory Pi subagent runner. |
| `src/structured-output.ts` | Terminating structured-output tool backed by TypeBox/JSON Schema. |
| `src/loop.ts` | Durable loop runtime and agent-action execution. |
| `src/loop-store.ts` | File-backed loop manifests, events, state, actions, and results. |
| `src/schema.ts` / `src/stable-json.ts` | Loop state validation, stable hashing, and safe keys. |
| `src/display.ts` | Workflow snapshots and compact text renderers. |
| `extensions/workflow.ts` | The Pi extension entrypoint. |

## Development

```bash
npm install
npm test     # biome check + tsc + unit tests
npm run dev
```

Parser unit tests live in `tests/workflow-parser.test.ts` and cover both accepted and rejected script shapes.

## Status

This is a prototype. It implements dynamic workflow scripts, subagents, parallel/pipeline, phases, abort, structured output, durable direct-agent artifacts with opt-in read reuse, the MVP durable `loop(...)` primitive, and a read-only `/workflows` dashboard. It does not yet implement workflow management/mutation, approval gates, parallel loop actions, or worktree isolation.

## License

MIT
