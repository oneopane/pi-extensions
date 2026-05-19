# PAM vs pi-subagents architecture comparison

## Scope

This note compares:

- `packages/pam`: the Persistent Agent Mesh Pi extension in this repository.
- `/tmp/pi-subagents`: the `pi-subagents` Pi extension checkout.

Both extend Pi with agent delegation/orchestration, but they optimize for different levels of abstraction.

## Persistent Agent Mesh (PAM)

### Purpose

PAM is a Pi-native, typed, durable, role-neutral TypeScript agent runtime and composition SDK. It treats agents, invocations, policies, manifests, runs, tasks, sessions, messages, programs, flow graphs, and audit evidence as durable runtime objects.

PAM is intentionally not a packaged set of semantic roles. Users define roles and workflows as trusted-local TypeScript definitions.

### Extension entry point

`index.ts` registers:

- Improvement Kit feedback domain integration.
- Core model/runtime tools from `src/registerCoreTools.ts`.
- Operational/audit/support tools from `src/registerOpsTools.ts`.
- TUI/dashboard commands and renderers from `src/registerUi.ts`.
- Resource discovery for PAM skills and prompt templates.
- A global `tool_call` policy hook that evaluates and records policy decisions before allowing or blocking tool execution.

### Core architecture

Important layers:

1. **Public SDK** (`src/sdk/*`, `src/flow.ts`)
   - `defineAgent`, `defineCompositeAgent`, `definePolicy`, `definePrompt` create typed registry modules.
   - `createFlow()` exposes `call`, `spawn`, `await`, `send`, `chain`, `parallel`, `loop`, `thread`, `forkFrom`, checkpoints, cancellation, and budget/control hooks.

2. **Typed registry and governance** (`src/core/registry/*`, `src/services/registry.ts`, `src/services/agentEvolution.ts`)
   - Loads trusted TypeScript modules from project/global PAM directories.
   - Tracks revisions and explicit draft approval before execution.
   - Separates typed definitions from durable agent session records.

3. **Runtime execution** (`src/core/runtime/*`, `src/sdkDispatch.ts`)
   - `InvocationRunner` prepares runs/tasks/invocations and manifests.
   - Model-backed agents execute through Pi SDK-backed normal Pi sessions.
   - Composite agents execute as first-class typed agents using the flow runtime.
   - `pam_final_output` captures structured final output for schema validation.

4. **Durable storage/event log** (`src/store.ts`, `src/core/storage/*`, `src/kernel/*`)
   - `MeshStore` persists `state.json`, `events.jsonl`, agent revisions, invocations, manifests, runs, messages, attachments, prompt snapshots, and reports.
   - Supports JSON and SQLite backends.
   - Event log and projectors build durable topology/timeline/lineage/program views.

5. **Policy and manifests** (`src/core/policy/*`, `src/core/runtime/manifest.ts`, `src/invocationManifest.ts`)
   - Policies constrain available tools, filesystem roots, orchestration, model/tool config, and runtime limits.
   - Manifests snapshot rendered prompts, policy config, tool availability, hashes, model config, and input hashes.

6. **Tools/UI** (`src/registerCoreTools.ts`, `src/registerOpsTools.ts`, `src/ui/*`)
   - Tools include typed registry browsing/reload, typed runs, durable calls/spawns/await/resume/interrupt, messages, parallel/chain convenience calls, queue/status/audit/artifact/schema/session utilities.
   - UI includes dashboard, object inspection, topology, lineage, timeline, policy trace, manifests, program monitor, wizards, and renderers.

### Design characteristics

- **Typed-first:** input/output schemas are part of agent definitions; structured output is validated.
- **Durable-first:** nearly every meaningful action becomes a persisted object/event.
- **Role-neutral:** no built-in `worker`/`reviewer` semantics in the core runtime.
- **Governed:** policies and manifests make execution inspectable and enforceable.
- **Composable:** flows are programmable TypeScript with first-class composite agents.
- **Audit-oriented:** redaction, hashes, refs, reports, and event logs are central.

### Functionality

PAM provides:

- Typed model-backed and composite agents.
- Trusted-local registry loading for agents/prompts/policies.
- Draft/approval lifecycle for agent revisions.
- Durable synchronous calls and background spawned invocations.
- Await/status/interrupt/resume for child sessions.
- Agent-to-agent durable messages.
- Chain, parallel, loop, thread, fork flow patterns.
- Standard durable behaviors for Ralph-like loops, recursive loops, and RLM workspaces.
- Policy enforcement, manifests, audit trails, artifact refs, session search/excerpts, schema validation, and rich TUI views.

## pi-subagents

### Purpose

`pi-subagents` is a Pi extension for practical delegation to focused child Pi sessions. It ships usable roles and workflows out of the box: `scout`, `researcher`, `planner`, `worker`, `reviewer`, `context-builder`, `oracle`, and `delegate`.

It is optimized for interactive parent-agent ergonomics: “ask reviewer,” “run parallel reviewers,” “use scout then planner,” “run this in the background,” etc.

### Extension entry point

`src/extension/index.ts` registers a single `subagent` tool plus slash/prompt bridges and TUI renderers. It also:

- Prevents recursive child registration when `SUBAGENT_CHILD_ENV=1`.
- Loads config from `~/.pi/agent/extensions/subagent/config.json`.
- Ensures result/async artifact directories exist.
- Registers slash commands like `/run`, `/chain`, `/parallel`, `/run-chain`, and `/subagents-doctor`.
- Starts async job tracking/result watching and notification handling.

### Core architecture

Important layers:

1. **Agent discovery/config** (`src/agents/*`, bundled `agents/*.md`)
   - Agents are Markdown files with frontmatter and system prompts.
   - Discovery merges builtin, user, and project agents.
   - Settings support overrides for model, thinking, tools, skills, context, prompt, disablement, etc.
   - Chains can be saved as `.chain.md` workflows.

2. **Tool and command interface** (`src/extension/schemas.ts`, `src/slash/*`)
   - The `subagent` tool supports single, parallel, chain, management, status, interrupt, and resume actions.
   - Slash commands compile user-friendly command syntax into `subagent` tool calls.
   - Prompt templates provide repeatable orchestration scaffolds.

3. **Foreground execution** (`src/runs/foreground/*`)
   - `createSubagentExecutor` resolves requested mode, agents, context, session directories, artifacts, intercom, control settings, and worktrees.
   - `runSync` spawns child `pi --mode json -p ...` processes, parses JSONL output, tracks progress/tool usage/tokens, truncates or saves output, and returns rendered results.
   - Chain execution pipes `{previous}` through sequential steps and supports parallel groups.

4. **Background execution** (`src/runs/background/*`)
   - Async mode writes run state/result files under extension async dirs.
   - Job tracker and result watcher surface progress and completion notices.
   - Status/resume/interrupt operate against async run dirs and child sessions.

5. **Context, safety, and coordination** (`src/shared/fork-context.ts`, `src/runs/shared/*`, `src/intercom/*`)
   - Supports fresh or forked child context.
   - Filters parent-only orchestration artifacts from forked child context.
   - Child sessions do not receive the `subagent` tool, avoiding unbounded recursion.
   - Optional `pi-intercom` bridge lets children ask the parent/supervisor for decisions or progress updates.
   - Control guards detect long-running/stalled/failed-mutating-tool situations.

6. **TUI/rendering/artifacts** (`src/tui/*`, `src/shared/artifacts.ts`)
   - Renders progress widgets, grouped results, async notifications, and saved artifact/session references.
   - Can save inputs, outputs, metadata, progress files, and session logs.

### Design characteristics

- **Ergonomic-first:** natural-language delegation and slash commands are the main surface.
- **Role-oriented:** useful built-in Markdown agents are central to the product.
- **Process-based:** child agents are separate `pi` CLI processes, not typed SDK invocations.
- **Session/artifact based:** durability exists as run dirs, JSONL/session files, progress/result artifacts, and async status, not as a normalized object/event store.
- **Parent-controlled orchestration:** chains, parallel groups, review loops, and prompt templates are driven by the parent session/tool.
- **Safety pragmatic:** recursion guards, child boundaries, fork filtering, worktrees, truncation, and attention/control notices.

### Functionality

`pi-subagents` provides:

- Built-in Markdown subagents and optional custom user/project agents.
- Single-agent, parallel, and chain execution.
- Foreground streaming and background async jobs.
- Slash commands and prompt templates for common workflows.
- Agent/chain create/update/delete/inspect management actions.
- Fresh or forked context inheritance.
- Per-step model/skill/output/read/progress overrides.
- Optional isolated git worktrees for parallel work.
- Optional `pi-intercom` supervisor channel.
- TUI progress widgets, status, resume, interrupt, notifications, and doctor diagnostics.

## Compare and contrast

| Dimension | PAM | pi-subagents |
|---|---|---|
| Primary goal | Typed durable agent runtime and SDK | Easy delegation to child Pi sessions |
| Default roles | None; role-neutral core | Ships `scout`, `planner`, `worker`, `reviewer`, etc. |
| Agent definition | Trusted TypeScript modules via `defineAgent` / `defineCompositeAgent` | Markdown files with frontmatter/system prompt |
| Type safety | Input/output schemas and validated structured final output | Tool parameter schemas; agent outputs are mostly text/artifacts |
| Execution backend | Pi SDK `AgentSession` plus PAM invocation runner | Spawns `pi --mode json` child processes |
| Persistence model | MeshStore state/events, durable objects, manifests, revisions, reports | Async/result/artifact/session files and in-memory foreground state |
| Policy | First-class typed policies, runtime gate, available-tool enforcement, audit records | Per-agent tools/extensions and pragmatic child boundary controls |
| Composition | Programmable flow algebra and composite agents | Tool modes, slash commands, prompt templates, saved chains |
| Observability | Topology/timeline/lineage/program/policy views, audit artifacts | Progress widgets, run status, session files, result artifacts |
| Background work | Durable spawned invocations with await/status/interrupt/resume | Async run dirs, job tracker, result watcher, status/resume/interrupt |
| Governance | Draft revisions, explicit approval, manifests/hashes | User/project overrides and config; no revision approval model |
| Best fit | Auditable, schema-constrained, reusable orchestration systems | Day-to-day multi-agent assistance and review/scout/worker workflows |

## Key architectural difference

PAM models orchestration as a durable typed runtime: every invocation is an object with policy, manifest, schema, session binding, events, and lineage. `pi-subagents` models orchestration as a parent Pi session launching focused child Pi CLI sessions and collecting their outputs.

In other words:

- PAM is closer to an **agent operating system / workflow runtime**.
- `pi-subagents` is closer to an **agent delegation UX layer**.

## Where they overlap

Both support:

- Delegating work to child agent sessions.
- Single, parallel, and chained execution patterns.
- Background/asynchronous work with status inspection.
- Session references and result artifacts.
- Parent-level control of child execution.
- Pi extension tool registration and TUI rendering.

## Where they differ most

1. **Typed contracts vs flexible prose**
   - PAM enforces schemas and structured outputs.
   - `pi-subagents` favors flexible Markdown roles and natural text handoffs.

2. **Durability depth**
   - PAM persists a normalized mesh of records/events/manifests.
   - `pi-subagents` persists practical files for async runs, artifacts, and sessions.

3. **Governance posture**
   - PAM treats loaded agent code and policy as governed runtime definitions.
   - `pi-subagents` treats agents as configurable prompts with override precedence.

4. **User experience**
   - PAM exposes many explicit tools and programmable SDK surfaces.
   - `pi-subagents` tries to make “ask a subagent” work immediately.

5. **Extensibility model**
   - PAM extension authors write TypeScript agent/policy/composite definitions.
   - `pi-subagents` users mostly write Markdown agents/chains and settings overrides.

## Complementary use

They can be viewed as complementary rather than direct replacements:

- Use `pi-subagents` when you want fast, ergonomic, role-based delegation inside a normal Pi conversation.
- Use PAM when you need typed outputs, auditable orchestration, durable manifests, governed agent revisions, policy traces, and reusable TypeScript workflows.

A plausible integration direction would be a PAM typed agent or composite that calls `pi-subagents`-style roles for exploratory work, or a `pi-subagents` adapter that delegates high-assurance steps to PAM typed agents. The main impedance mismatch is data model: PAM wants schema-validated durable invocation records; `pi-subagents` returns primarily textual/session/artifact results from child CLI runs.
