# Updated Architecture Note: PAM, Ralph, RLM, and Pi Sessions

## 1. Executive summary

PAM should evolve from durable model invocations into a **durable algebraic flow runtime** backed natively, for local interactive Pi execution, by Pi session JSONL files.

The core design is:

```text
Runtime state = evolving execution graph
Programs = admissible graph evolution rules
Flow primitives = durable graph transformations
Pi sessions = canonical local interactive event log
PAM indexes = derived projections for ergonomic querying
```

Ralph and RLM should not be implemented as separate special systems.

```text
Ralph-style behavior
  = loop + checkpoint + guard + send/call + budget

RLM-style behavior
  = loop/fixpoint + context handles + search/slice/chunk
    + map/parallel + observe/reduce + call/send + budget
```

So recursion should **not** be a privileged primitive. It should emerge compositionally from smaller durable algebra primitives.

---

## 2. Core abstraction

The deepest abstraction is:

```text
durable continuation over externalized state
```

More precisely:

```text
Runtime state
  evolving execution graph

ExecutionGraph
  internal/conceptual semantic model, not necessarily the public API surface

Program
  typed admissibility/evolution system over that graph

Callable
  named typed unit that can expand the graph

Agent
  model-backed callable capability

Session
  conversational projection over graph nodes

Run
  concrete graph expansion from invoking a callable

Continuation
  graph evolution resumed from a checkpoint/frontier
```

A program is not merely a workflow DAG. It defines which graph expansions are valid:

```text
given graph G,
which nodes/edges/events may be introduced next?
```

Examples of graph transformations:

```text
call model
send to session
fork session
branch
merge
map
reduce
observe
checkpoint
finalize
```

The graph/evolution framing should guide implementation and projection semantics, but PAM should not expose the deepest abstraction too early. Public APIs should stay centered on stable concepts like:

```text
Callable
Agent
Program
Session
Run
ContextHandle
Observation
BudgetLedger
PamObjectRef
PamObjectProjection
PamObjectAction
PamRelationEdge
TimelineEvent
AttentionItem
```

### UI projection/action layer

PAM’s UI should be an object-centric projection/action shell over durable orchestration state:

```text
PamObjectRef -> PamObjectProjection -> PamObjectAction[]
```

`PamObjectProjection` is derived from execution events, Pi custom entries, indexes, manifests, artifacts, and relation edges. It is not source of truth.

`PamObjectAction` is state-sensitive and capability-aware. Any action that changes execution state must call runtime services and append durable events; TUI state must never become an alternate control plane.

---

## 3. Architecture layers

PAM should be organized as a small durable execution kernel, a standard behavior library, and a userspace/application layer.

```text
PAM Kernel / Core Runtime
  durable algebraic execution substrate

PAM Standard Behaviors
  reusable loop, recursion, workspace, review, and debugging programs

PAM Userspace
  concrete project agents, schemas, prompts, policies, and workflows
```

The key design principle is:

```text
Make Ralph/RLM implementable in userspace.
Ship canonical implementations as PAM standard behaviors.
Keep only the algebra/runtime substrate in core.
```

### PAM Kernel / Core Runtime

The kernel should be useful on its own for defining robust typed agents and programs. It owns the semantics that must be durable, policy-governed, replayable, and inspectable.

Kernel responsibilities:

```text
typed agent/program registry
Flow IR primitives
execution runtime
execution log abstraction
Pi custom-entry backend
ProgramRun / NodeRun projections
checkpoint creation and replay boundaries
pause/resume/cancel state transitions
budget ledger and scoped budget inheritance
context handles and context operations
observation envelopes
agent session binding semantics
policy enforcement
projection/index services
generic object inspection UI
generic safe action runner primitives
```

The kernel should not hardcode Ralph or RLM as privileged runtime systems. It should expose the primitives that make those behaviors possible.

### PAM Standard Behaviors

Standard behaviors are shipped with PAM and provide reusable higher-level programs/macros over the kernel.

Examples:

```text
pam.std.loop.autonomousTask
pam.std.loop.recursiveTask
pam.std.rlm.workspace
pam.std.rlm.mapReduceContext
pam.std.review.implementWithReview
pam.std.debug.investigateFailure
```

Standard behavior responsibilities:

```text
Ralph-like autonomous loops
recursive Ralph-like loops
RLM workspace/decomposition behavior
map/reduce over context handles
reflection and replanning cadence
specialized loop/workspace/frontier projections
attention rules for loops, recursion, and workspaces
specialized but runtime-backed control views
```

Standard behaviors lower to ordinary Flow IR and emit ordinary execution events. They may define convenience APIs and UI projections, but they must not bypass execution logs, checkpoints, budgets, policies, or session semantics.

### PAM Userspace / Applications

Userspace contains concrete project behavior:

```text
agent definitions
schemas
prompts
policies
domain-specific programs
project-specific behavior composition
custom labels or project-specific views
```

Userspace should be able to compose both kernel primitives and standard behaviors. A sophisticated user should be able to implement a custom Ralph-like loop or RLM-like workspace entirely in userspace, but the canonical versions should live in the standard behavior layer for consistency, observability, and shared UI support.

### Layering rule

A feature belongs in the kernel only if it introduces new durable semantics that cannot be expressed by existing primitives, for example a new checkpoint boundary, budget rule, session-binding semantic, policy decision, or event-log requirement.

If a feature can be expressed as a composition of existing primitives, it belongs in standard behaviors or userspace.

---

## 4. Current PAM architecture and gap

Current PAM is durable at model invocation boundaries:

```text
flow.call(...)
  -> invocation
  -> manifest
  -> prompt snapshot
  -> structured result
  -> events
```

But weaker at workflow/control boundaries:

```text
chain
parallel
loop
branch
composite TypeScript orchestration
```

Opaque composites make it hard to:

```text
resume
replay
inspect
visualize
budget
checkpoint
policy-check control flow
```

The target is to make PAM’s flow algebra itself durable, inspectable, and resumable.

---

## 5. Core runtime primitives, not explicit recursion

The runtime should be built from small composable primitives.

```text
Dataflow:
  bind
  project
  merge

Control:
  sequence
  branch
  loop/fixpoint
  guard
  final

Concurrency:
  parallel
  map
  race
  quorum

Agent/session:
  call
  send
  fresh
  continue
  fork

Context:
  context.handle
  context.search
  context.slice
  context.chunk
  context.peek

Aggregation:
  observe
  reduce

Durability:
  checkpoint
  pause
  resume
  cancel

Policy:
  budget
  capability scope
  depth/calls/fanout/context limits
```

Then higher-level patterns are just programs/macros over these primitives:

```text
Ralph loop
  = loop + checkpoint + guard + send/call

RLM-style decomposition
  = loop/fixpoint + context ops + map/parallel
    + call/send + observe + reduce + budget
```

`flow.recursive(...)`, if it exists, should be a convenience macro or library program, not a core primitive.

These primitives define the kernel boundary. Anything expressible as a composition of these primitives belongs in PAM Standard Behaviors or userspace unless it requires new durability, policy, checkpoint, budget, or session semantics.

---

## 6. Programs and durable Flow IR

Replace or complement opaque composites with typed programs:

```ts
defineProgram({
  id: "implement-with-review",
  input,
  output,
  body: ({ flow, input }) =>
    flow.sequence([
      flow.send("worker").input(input).as("implementation"),
      flow.send("reviewer").input(({ implementation }) => ({
        artifact: implementation.artifactRef,
      })).as("review"),
      flow.branch(({ review }) => review.needsPatch)
        .then(flow.send("worker").mode("continue").as("patch"))
        .else(flow.final(({ implementation }) => implementation)),
    ]),
})
```

A program lowers into durable Flow IR.

Potential node types:

```ts
type FlowNode =
  | CallNode
  | SendNode
  | SequenceNode
  | ParallelNode
  | MapNode
  | ReduceNode
  | BranchNode
  | LoopNode
  | GuardNode
  | ContextNode
  | ObserveNode
  | CheckpointNode
  | FinalNode
```

Every node execution produces events and can be projected as a `NodeRun`.

---

## 7. Public callable model

Public API can be unified:

```text
Callable / Unit / Procedure
```

Implementation kinds remain distinct:

```text
model-backed agent
program-backed flow
native tool/effect
generated program
```

Unified invocation:

```ts
flow.invoke("worker", input)
flow.invoke("repair-with-review", input)
```

Runtime distinction:

```text
model callable
  render prompt
  bind/select session
  call Pi SDK
  validate structured output

program callable
  execute Flow IR
  run child callables
  branch/loop/reduce
  checkpoint
  consume budget
```

---

## 8. Agent/session/continuation model

Important distinction:

```text
Agent
  model-backed callable capability

Session
  stateful/conversational projection over graph nodes

Invocation
  one message/turn sent to a bound session

Flow continuation
  resume algebraic workflow from checkpoint
```

Agent continuation should be explicit:

```ts
flow.send("worker").mode("fresh" | "continue" | "fork" | "auto")
```

or via binding:

```ts
flow.agent("worker", { binding: "per-artifact" })
```

Do not conflate:

```text
continue same agent chat
```

with:

```text
resume durable flow execution
```

---

## 9. Sessions as projections

A Pi session is not merely “a file of messages.” Conceptually it is a projection over a shared execution graph.

Example:

```text
Session A:
  msg -> invoke(B) -> msg

Session B:
  invoke(B) -> child msg -> child result
```

The invocation node belongs to both views.

This supports:

```text
multi-agent workflows
branching/forking
agent continuation
parent/child calls
observability
cross-session graph reconstruction
```

Session projections should expose navigable relation edges:

```text
AgentSessionBinding selected Session
Invocation belongs-to Session projection
ProgramRun spans Session refs
Session fork-of Session
Session continued-by Invocation
```

Session actions such as `open-session`, `switch-session`, `fork-session`, and `new-session-from-invocation` must be derived from session refs and enabled only when PAM has enough Pi session metadata to perform them safely. MVP should prefer safe inspection and handoff actions over true session mutation.

---

## 10. Native Pi session data model

PAM should use Pi session JSONL files as the **canonical local durable storage** for interactive Pi extension/runtime state.

Pi gives:

```text
append-only JSONL session files
branch-aware id/parentId tree
custom entries invisible to LLM
custom messages visible to LLM
resume/reload behavior
SessionManager APIs
```

Projection and replay must be branch-aware. By default, PAM should rebuild state from the active branch path, not from every entry in the JSONL tree. Entries on abandoned branches should not affect active projected state unless a query explicitly asks for all branches.

So instead of inventing a parallel primary store, PAM should append custom events directly:

```ts
pi.appendEntry("pam.node_run", {
  event: "completed",
  nodeRunId: "node_123",
  programRunId: "run_abc",
  nodeId: "reviewer",
  outputRef: "artifact_out",
  budgetDelta: { usedCalls: 1 },
});
```

On resume:

```ts
const events = ctx.sessionManager
  .getEntries()
  .filter(e => e.type === "custom" && e.customType.startsWith("pam."));

const activeBranchEvents = selectActiveBranchPath(events);
const runs = projectProgramRuns(activeBranchEvents);
```

UI and control actions should also be event-sourced when they affect durable state:

```text
pam.relation.recorded
pam.attention.acknowledged
pam.attention.resolved
pam.action.requested
pam.action.completed
pam.action.failed
```

Ephemeral display state — selected row, active tab, open modal, scroll position, search filter — is TUI-only state and should not be confused with runtime state.

---

## 11. Custom entries vs custom messages

Use Pi primitives deliberately:

```text
custom entry
  durable runtime/control state
  not sent to LLM

custom_message
  durable model-visible observation
  included in LLM context

context hook
  ephemeral context injection

artifact/context ref
  large data outside chat transcript
```

Mapping:

```text
ProgramRun / NodeRun / checkpoints / budgets
  -> custom entries

Compact observations / loop summaries for model
  -> custom_message or explicit prompt fragment

Large raw output / context slices
  -> artifacts and context handles
```

This keeps model context clean while preserving durable runtime state.

---

## 12. Event-sourced PAM semantics

`ProgramRun`, `NodeRun`, `Checkpoint`, and `BudgetLedger` should be semantic projections, not necessarily primary tables.

Canonical event examples:

```text
pam.program_run.started
pam.program_run.completed
pam.flow.node_started
pam.flow.node_completed
pam.branch.evaluated
pam.loop.iteration_started
pam.loop.iteration_completed
pam.checkpoint.created
pam.budget.consumed
pam.context_handle.created
pam.observation.created
pam.agent_session.selected
```

Projected objects:

```text
Program
ProgramRun
NodeRun
LoopRun
LoopIteration
RecursiveWorkspace
RecursiveStep
Checkpoint
BudgetLedger
ContextHandle
ObservationEnvelope
AgentSessionBinding
ExecutionGraph
```

UI-facing projections:

```text
PamObjectRef
PamObjectProjection
PamObjectAction
PamRelationEdge
TimelineEvent
AttentionItem
```

Useful relation examples:

```text
ProgramRun contains NodeRun
NodeRun caused Invocation
Invocation produced Manifest
NodeRun consumed ContextHandle
NodeRun produced Observation
LoopRun contains LoopIteration
RecursiveWorkspace contains RecursiveStep
RecursiveStep caused child ProgramRun / Invocation
ProgramRun governed-by Policy
ProgramRun blocked-by BudgetLedger
Checkpoint resumed-by ProgramRun
Session fork-of Session
```

If an index is deleted, PAM should rebuild it from session JSONL files.

---

## 13. PAM indexing layer

Pi session files should be the durable source of truth for local interactive Pi execution. PAM should add a derived index for ergonomic retrieval.

```text
Canonical:
  Pi session JSONL custom entries on the relevant active branch path

Derived:
  PAM index/projections
```

Possible indexes:

```text
programRunsById
nodeRunsByProgramRun
activeLoops
checkpointsByRun
contextHandlesByRun
sessionRefsByProgramRun
budgetLedgers
executionGraph
objectsByRef
relationsByRef
timelineByRef
attentionItems
actionsByRef
topologyByRun
lineageByRef
budgetBySubtree
sessionBindingsByRun
```

These indexes power `/pam inspect`, topology, timeline, lineage, attention, autocomplete, and object actions. They remain rebuildable projections.

This supports queries like:

```text
show active program runs
show loop status
find all node runs for programRun X
show children of invocation Y
show budget consumption by subtree
show context handles used by this run
```

Index storage can be disposable:

```text
~/.pi/pam/index.sqlite
```

or another local cache. The important rule:

```text
Index is cache/projection, not source of truth.
```

---

## 14. Execution log abstraction

Even with Pi-native storage, PAM should define a log abstraction:

```ts
interface PamExecutionLog {
  append(type: string, payload: Json): Promise<EntryRef>
  read(filter?: EntryFilter): Promise<PamEvent[]>
}
```

Backends:

```text
PiSessionExecutionLog
  writes SessionManager.appendCustomEntry / pi.appendEntry

PiSessionIndex
  scans and indexes session JSONL files

MeshStoreExecutionLog
  optional non-Pi backend

DualExecutionLog
  writes to Pi sessions and optional global store/index
```

For Pi-local interactive extension use, `PiSessionExecutionLog` should be the default. Other backends may be appropriate for non-interactive PAM runs, tests, services, global registries, artifact stores, or cross-session/global indexes.

If PAM dual-writes to Pi sessions and another store, one log must be authoritative for each run or both logs must share stable event IDs and reconciliation rules. Otherwise dual-write can create split-brain runtime state.

UI actions that mutate execution state must go through this execution log/runtime layer. For example, pause, resume, cancel, retry, rerun, replay, acknowledge, and resolve should append durable events or invoke runtime services that do so.

The TUI must not mutate projected state directly.

---

## 15. Cross-session workflows

A PAM program run may span multiple Pi sessions:

```text
coordinator session
worker session
reviewer session
tester session
child/forked sessions
```

Do not force all data into one session. Instead, use linking events:

```ts
pi.appendEntry("pam.session_link", {
  programRunId,
  role: "worker",
  sessionId,
  sessionFile,
  entryId,
});
```

The coordinator session can hold root control events, while child sessions hold local model/turn events. The PAM index stitches them into one execution graph.

---

## 16. Ralph under this model

Ralph-like behavior belongs in PAM Standard Behaviors, not the kernel. It becomes a composed durable program pattern:

```text
loop
+ checkpoint each iteration
+ guard/completion condition
+ budget
+ optional send/follow-up UI adapter
```

Ralph’s existing mechanism:

```ts
pi.sendUserMessage(..., { deliverAs: "followUp" })
```

remains useful as a UI transport, but not the core engine.

Important Ralph lessons to preserve:

```text
persist loop state separately from model context
persist a human-readable task/checklist artifact
advance only at explicit iteration boundaries
inject loop instructions when the agent starts
support reflection cadence every N iterations
detect an explicit completion signal
support pause/resume/status/archive/clean UI
rehydrate active loops on session_start
```

In PAM terms, Ralph’s task/checklist file becomes an artifact or context handle, and Ralph’s state file becomes checkpoint, loop, budget, and status events.

Recursive Ralph-like loops are nested `ProgramRun` / `LoopRun` structures with inherited budgets, checkpoint hierarchy, child observations, and pause/cancel subtree semantics. No separate recursive-loop runtime is needed if the kernel supports nested program runs, scoped budgets, checkpoint boundaries, and subtree control events.

Core durable events live in Pi session custom entries:

```text
pam.program_run.started
pam.loop.iteration_started
pam.node_run.started
pam.node_run.completed
pam.checkpoint.created
pam.loop.iteration_completed
pam.program_run.paused/resumed/completed
```

Model-visible summaries, if needed, are custom messages.

Ralph-style loop UI should expose:

```text
/pam loop status
/pam loop inspect loopRun:<id>
/pam loop pause loopRun:<id>
/pam loop resume loopRun:<id>
/pam loop cancel loopRun:<id>
/pam loop timeline loopRun:<id>
/pam loop checklist loopRun:<id>
```

Loop projections should show:

```text
current iteration
max iterations
reflection cadence
last checkpoint
completion condition
pause/cancel status
task/checklist artifact
next safe actions
```

---

## 17. RLM-style behavior under this model

RLM behavior belongs in PAM Standard Behaviors. It should be a composed program family, not a runtime primitive.

The kernel provides context handles, loop/fixpoint, call/send, observations, budgets, checkpoints, and session bindings. The standard behavior layer packages those primitives into reusable RLM workspace/decomposition programs.

The behavior emerges from:

```text
loop/fixpoint
context handles
search/slice/chunk/peek
map/parallel
call/send
observe
reduce
budget
checkpoint
```

A model-authored controller may emit typed steps or Flow IR fragments, but PAM validates them before execution.

Recursive child calls should default to fresh child contexts/sessions. Continuing or forking an existing session should be explicit and policy-controlled, because true RLM behavior depends on child calls receiving independent context windows rather than polluting or depending on the parent chat transcript.

Example typed step DSL:

```ts
type DecompositionStep =
  | { op: "search"; handle: string; query: string; as: string }
  | { op: "slice"; handle: string; range: unknown; as: string }
  | { op: "call"; target: string; input: unknown; as: string }
  | { op: "parallel"; calls: DecompositionStep[]; as: string }
  | { op: "reduce"; inputs: string[]; instruction: string; as: string }
  | { op: "final"; value: unknown }
```

This is optional program-specific schema, not a foundational runtime type.

### ypi design lessons

The ypi prototype demonstrates the minimal RLM scaffold:

```text
external prompt/context handle, such as $CONTEXT
recursive query executable, such as rlm_query
fresh child Pi processes/sessions for subcalls
depth, timeout, call-count, and budget guardrails
optional jj workspace isolation for recursive editing
```

PAM should preserve these properties while replacing shell/text conventions with:

```text
typed Flow IR or typed step DSL
policy-gated recursive calls
structured outputs
compact observation envelopes
Pi custom-entry execution events
derived graph/index projections
```

So ypi is useful evidence for the shape of true RLM behavior, but PAM should not copy its shell-first interface as the native abstraction.

RLM workspace UI should expose:

```text
/pam rlm inspect recursiveWorkspace:<id>
/pam rlm frontier recursiveWorkspace:<id>
/pam rlm observations recursiveWorkspace:<id>
/pam rlm topology recursiveWorkspace:<id>
/pam rlm timeline recursiveWorkspace:<id>
/pam rlm budget recursiveWorkspace:<id>
/pam rlm context recursiveWorkspace:<id>
```

Recursive workspace projections should show:

```text
root context handles
frontier state
recursive depth
child calls
pending/reduced observations
budget consumption
failed/stalled branches
fresh/continued/forked session bindings
```

---

## 18. Context handles

Context handles are foundational because they enable externalized state without dumping data into model context.

```ts
type ContextHandle = {
  handleId: string
  kind: "file" | "artifact" | "repo" | "session" | "text" | "search-result"
  sourceRef: string
  metadata: unknown
  createdAt: string
}
```

Operations:

```ts
flow.context.create(...)
flow.context.fromFile(...)
flow.context.fromArtifact(...)
flow.context.search(handle, query)
flow.context.slice(handle, range)
flow.context.chunk(handle, strategy)
flow.context.peek(handle, limit)
```

Events:

```text
pam.context_handle.created
pam.context_handle.searched
pam.context_handle.sliced
pam.context_handle.chunked
```

---

## 19. Observation envelopes

Child/subprogram results should return compact observations.

```ts
type ObservationEnvelope = {
  status: "ok" | "failed" | "partial"
  summary: string
  refs: ArtifactRef[]
  childInvocationIds: string[]
  omittedBytes: number
  costDelta?: number
  confidence?: number
}
```

Storage split:

```text
observation metadata
  custom entry

model-visible summary
  custom_message / prompt fragment

raw output
  artifact/context ref
```

Observation envelopes should have collapsed and expanded UI renderings.

Collapsed:

```text
status
summary
refs
omittedBytes
costDelta
```

Expanded:

```text
child invocation refs
artifact refs
confidence
failure details
raw-output/context refs
```

---

## 20. Budget ledger

Unify limits across loops, generated programs, fanout, and context access.

```ts
type BudgetLedger = {
  maxIterations?: number
  maxDepth?: number
  maxCalls?: number
  maxFanout?: number
  maxParallelism?: number
  maxRuntimeMs?: number
  maxContextBytesRead?: number
  maxObservationBytes?: number
  maxToolCalls?: number

  usedIterations: number
  usedCalls: number
  usedContextBytes: number
  usedToolCalls: number
}
```

Rule:

```text
Every primitive checks and consumes budget.
Every child inherits scoped budget.
Every budget delta is logged as a durable event.
```

Budget ledgers should be inspectable by run and subtree. UI should answer:

```text
where budget was consumed
which node exceeded limits
what budget remains
which child inherited which scoped budget
which policy decision blocked further work
```

---

## 21. Generated programs

Programs may generate/select/specialize other programs, but only by emitting validated Flow IR.

Pipeline:

```text
program generator
  -> FlowProgram IR
  -> validate
  -> typecheck
  -> policy-check
  -> execute
```

Do not execute arbitrary model-generated TypeScript.

If arbitrary JS/Python execution is ever added, it should be a separate sandboxed capability with explicit policy gates, resource limits, and isolation. The MVP path should execute only validated Flow IR or typed step DSL operations.

This allows RLM-like adaptive decomposition while preserving safety, replayability, and policy enforcement.

---

## 22. UI projection and control surfaces

PAM should expose durable flow state through an object-centric Pi extension/TUI shell.

Core triad:

```text
PamObjectRef -> PamObjectProjection -> PamObjectAction[]
```

Canonical commands:

```text
/pam
/pam inspect <ref>
/pam attention
/pam search [query]
/pam browse [type]
/pam topology <ref>
/pam timeline <ref>
/pam lineage <ref>
/pam explain-policy <ref>
/pam replay <manifestId>
```

Durable-flow commands:

```text
/pam inspect programRun:<id>
/pam inspect nodeRun:<id>
/pam topology programRun:<id>
/pam timeline programRun:<id>
/pam budget programRun:<id>
/pam context show contextHandle:<id>
/pam artifact inspect artifact:<id>
```

The default `/pam` view should be attention-first, not telemetry-first. Attention items should be derived from durable runtime state:

```text
program-run-failed
node-run-failed
loop-paused
loop-stale
checkpoint-resumable
budget-nearly-exhausted
budget-exhausted
recursive-frontier-stalled
rlm-child-failed
context-handle-stale
observation-too-large
policy-blocked
session-binding-missing
branch-projection-conflict
```

Every modal/TUI view should also be able to emit a compact `custom_message` such as `pam-object-projection` when the model should see the summary. Raw runtime ledgers and full recursive traces should remain custom entries/artifacts unless explicitly shared.

---

## 23. Risks and constraints

Key risks:

```text
runaway loops/fanout
context pollution
graph explosion
stale/corrupt index
cross-session reconstruction complexity
model-authored control-flow safety
prompt injection through external context
editing side effects
resume arbitrary JS stack is impossible
querying many session files can be awkward
budget propagation bugs across child/subtree runs
dual-write split brain
active-branch vs all-branch replay confusion
sandbox escape if arbitrary code is introduced
UI actions bypass runtime semantics
stale projections after branch switch/resume
operator cancels/resumes wrong subtree
attention fatigue
dense graph views become unusable
custom messages pollute model context
unsafe session switch/fork actions
TUI state mistaken for durable runtime state
```

Mitigations:

```text
hard budgets
compact observations
derived/rebuildable indexes
custom entries for control state
custom messages only for model-visible summaries
validated Flow IR
read-only/artifact-write first
isolated workspaces for recursive/editing subruns
resume only at explicit checkpoints or step boundaries
branch-aware projection by default
stable event IDs and reconciliation rules for dual-write
all mutating actions route through runtime services
risk labels: safe/review/dangerous
confirmation for review/dangerous actions
object refs shown in every action confirmation
active branch displayed in projections
message fallback for every modal view
status conveyed by text/icons, not color alone
```

---

## 24. Migration plan

This section summarizes the migration direction. The detailed phased implementation plan lives in `docs/pam_rlm_ralph_plan.md`.

1. **Document current state**
   - calls durable
   - workflows not incrementally durable
   - composites opaque

2. **Define primitive durable algebra**
   - sequence, branch, loop, map, reduce, observe, checkpoint, context ops, budget

3. **Adopt Pi-native execution log**
   - append PAM custom entries into session JSONL for local interactive runs
   - define event schemas
   - define branch-aware projection rules

4. **Build PAM index**
   - scan sessions
   - project program runs/node runs/checkpoints/budgets from the relevant active branch paths by default
   - make index disposable/rebuildable

5. **Persist existing flow nodes incrementally**
   - chain/sequence
   - parallel/map
   - loop
   - branch
   - checkpoints

6. **Add agent session binding**
   - fresh/continue/fork/auto
   - log session selection events

7. **Add context handles and observations**

8. **Implement Ralph-like loop as program/macro**
   - not as standalone loop tool

9. **Implement RLM-style decomposition as program/macro**
   - composed from primitives
   - not core recursion primitive

10. **Add baseline UI commands**
   - `/pam flow status`
   - `/pam loop status`
   - `/pam flow pause/resume/cancel`
   - `/pam session show`
   - `/pam context show`

11. **Define UI object model**
   - `PamObjectRef`
   - `PamObjectProjection`
   - `PamObjectAction`
   - `PamRelationEdge`
   - `TimelineEvent`
   - `AttentionItem`

12. **Build projection services**
   - inspect
   - list/search
   - topology
   - timeline
   - lineage
   - attention
   - actions

13. **Add durable-flow object refs**
   - `programRun`
   - `nodeRun`
   - `loopRun`
   - `recursiveWorkspace`
   - `checkpoint`
   - `budgetLedger`
   - `contextHandle`
   - `observation`
   - `agentSessionBinding`

14. **Add object-shell commands**
   - `/pam inspect`
   - `/pam attention`
   - `/pam topology`
   - `/pam timeline`
   - `/pam lineage`
   - `/pam explain-policy`

15. **Add specialized control surfaces**
   - Ralph loop status/control
   - RLM workspace/frontier/observation views
   - budget/context/artifact inspectors
   - agent session binding inspector

16. **Add safe action runner**
   - pause/resume/cancel/retry/rerun/replay
   - risk labels and confirmations
   - durable action events

17. **Add renderers and autocomplete**
   - `pam-object-projection`
   - compact tool renderers
   - object ref completions

---

## 25. Final design sentence

PAM should become a **Pi-native, event-sourced, durable algebraic flow runtime** for interactive Pi execution:

```text
Primitive flow operations produce graph-evolution events.
Pi session JSONL custom entries store those events durably for local interactive runs.
PAM indexes/projectors reconstruct semantic views.
Pi extension/TUI object projections make those views inspectable, navigable, and safely actionable without becoming source of truth.
Ralph and RLM emerge as composed programs over the same primitives.
```

This preserves Pi’s native session/branch/resume model while giving PAM typed programs, durable control flow, context handles, observation envelopes, budgets, and graph-level observability.
