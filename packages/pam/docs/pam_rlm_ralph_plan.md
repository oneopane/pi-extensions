# PAM Durable Flow / Ralph / RLM Implementation Plan

## 1. Goal and scope

Implement the architecture described in `docs/pam_rlm_ralph_upgrade.md`: evolve PAM from durable model invocations into a Pi-native, event-sourced, durable algebraic flow runtime.

The implementation should preserve these invariants:

```text
PAM Kernel provides durable primitives.
PAM Standard Behaviors compose those primitives into Ralph/RLM patterns.
PAM Userspace defines concrete agents, programs, policies, prompts, and schemas.
UI views are projections/actions over durable state, not source of truth.
Pi custom entries are the canonical local interactive execution log.
Indexes and object projections are rebuildable.
```

Out of scope for the first implementation pass:

```text
arbitrary model-generated JS/Python execution
true background daemon execution
web UI
unbounded recursive editing in the root workspace
non-Pi global service backend as the default store
```

---

## 2. Architecture layers

### 2.1 PAM Kernel / Core Runtime

Kernel owns semantics that must be durable, replayable, inspectable, and policy-governed.

Responsibilities:

```text
typed agent/program registry
Flow IR primitives
execution runtime
execution log abstraction
Pi custom-entry execution log backend
ProgramRun / NodeRun event projections
checkpoint boundaries
pause/resume/cancel state transitions
budget ledger and scoped budget inheritance
context handles and context operations
observation envelopes
agent session binding semantics
policy enforcement
projection/index services
generic object inspection UI/action runner primitives
```

Kernel must not hardcode Ralph or RLM as privileged runtime systems.

### 2.2 PAM Standard Behaviors

Standard behaviors are shipped with PAM but lower to ordinary Flow IR and emit ordinary execution events.

Initial standard behaviors:

```text
pam.std.loop.autonomousTask
pam.std.loop.recursiveTask
pam.std.rlm.workspace
pam.std.rlm.mapReduceContext
pam.std.review.implementWithReview
pam.std.debug.investigateFailure
```

Responsibilities:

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

### 2.3 PAM Userspace / Applications

Userspace contains concrete behavior:

```text
agent definitions
schemas
prompts
policies
domain programs
project-specific workflows
custom labels/views when needed
```

Userspace should be capable of implementing custom Ralph/RLM-like behavior using kernel primitives, but canonical reusable implementations should live in PAM Standard Behaviors.

---

## 3. Refactor execution strategy

This implementation is a redesign, not a purely incremental patch series. The implementation should preserve public contracts and userspace compatibility, but it should not preserve legacy internals by default.

### Replacement over patching

When a module’s data model is being fundamentally replaced, prefer this sequence:

```text
write the new module around the new model
route the public boundary through it
quarantine or delete obsolete tests with notes
remove old internals after the replacement path is validated
```

Avoid repeatedly patching old modules to mimic the new architecture. If old internals fight the durable event/projector/runtime model, replace them coherently.

### Compatibility shims

Compatibility shims are allowed at public boundaries:

```text
SDK exports
service barrels
tool and command names
existing userspace agent definitions
manifest/replay evidence formats when possible
```

Avoid deep compatibility shims in kernel internals. Internal shims are allowed only when they mark a deliberate migration boundary and have a removal plan.

### Test policy

Classify tests as:

```text
contract
  public SDK/tool/userspace behavior that should remain stable

architecture
  tests for new durable events, projectors, Flow IR, and runtime semantics

migration
  old behavior that should remain during transition but may need new internals

legacy
  tests that assert obsolete private implementation details
```

Legacy tests may be quarantined or deleted if they encode obsolete architecture. Quarantine requires a reason and replacement coverage or a scheduled replacement phase.

### Phase validation

Each phase has phase-critical validation. Full-suite green is required by hardening/final release, but early phases may proceed with documented quarantined legacy failures when:

```text
the phase-critical targeted tests pass
stable public contract tests pass or intentional contract changes are documented
all remaining failures are categorized
legacy failures have quarantine/replacement notes
```

If more than five tests fail after a planned cutover, stop fixing failures one by one. Categorize failures first:

```text
obsolete test assumption
public contract regression
implementation bug
fixture/import churn
unrelated pre-existing failure
```

### Cut lines and commit discipline

Each phase should declare expected file areas before making changes. Each phase should commit only validated phase changes where practical. If a phase expands beyond scope, split it before committing.

Prefer a vertical slice that works end-to-end over broad scaffolding. Every phase should prove at least one path from durable event append to projection and test or UI/query when applicable.

---

## 4. Phased implementation

### Phase 0 — Inventory and compatibility baseline

Goals:

```text
map current runtime objects
map current store/event files
map current flow/composite execution paths
identify existing flow graph persistence boundaries
identify current UI command/rendering entry points
establish regression tests before runtime changes
```

Deliverables:

```text
current-state notes in this plan or a linked implementation issue
baseline test results
test classification table: contract / architecture / migration / legacy
rewrite/protect module list
expected phase cut lines
module/file inventory for runtime, store, UI, tools, and SDK exports
```

Phase 0 should explicitly decide whether new durable runtime modules start under `src/kernel/**` or use a strangler path under existing `src/core/**`, such as `src/core/durable/**`, to reduce import churn.

Acceptance criteria:

```text
no behavior change unless only docs/task metadata are committed
existing typed agents and composite flows still run or baseline failures are documented
current UI commands still work or baseline failures are documented
test quarantine policy is ready before code refactors begin
```

---

### Phase 1 — Execution event schema and log abstraction

Goals:

```text
define PAM execution event envelope
define stable event IDs and schema versions
define PiSessionExecutionLog backend
define branch-aware read/projection rules
define optional MeshStore/DualLog interfaces without making them default
```

Initial event families:

```text
pam.program_run.started
pam.program_run.completed
pam.program_run.failed
pam.program_run.paused
pam.program_run.resumed
pam.program_run.cancelled
pam.flow.node_started
pam.flow.node_completed
pam.flow.node_failed
pam.branch.evaluated
pam.loop.iteration_started
pam.loop.iteration_completed
pam.checkpoint.created
pam.budget.consumed
pam.context_handle.created
pam.context_handle.searched
pam.context_handle.sliced
pam.context_handle.chunked
pam.observation.created
pam.agent_session.selected
pam.relation.recorded
pam.attention.acknowledged
pam.attention.resolved
pam.action.requested
pam.action.completed
pam.action.failed
```

Implementation notes:

```text
Pi local interactive backend writes custom entries, not custom messages.
Projection defaults to the active branch path.
Custom messages are only for compact model-visible summaries.
Dual-write requires shared event IDs and reconciliation rules.
```

Acceptance criteria:

```text
can append/read PAM custom events from the current Pi session
can filter active-branch events
can replay events into a basic in-memory projection
index deletion does not lose source events
new architecture tests cover the event/log path
old event/store tests are not patched one by one if they assert obsolete internals
```

---

### Phase 2 — ProgramRun / NodeRun projections and indexes

Goals:

```text
project ProgramRun from execution events
project NodeRun from execution events
project Checkpoint, BudgetLedger, ContextHandle, ObservationEnvelope, AgentSessionBinding
create rebuildable index structures for ergonomic querying
```

Indexes:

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
topologyByRun
lineageByRef
budgetBySubtree
sessionBindingsByRun
```

Acceptance criteria:

```text
projectors are deterministic and idempotent
index can be rebuilt from Pi session custom entries
ProgramRun/NodeRun are not required to be primary database tables
branch-aware projection is tested
projection tests are rewritten around the new event-sourced model rather than preserving obsolete shape assertions
```

---

### Phase 3 — Durable Flow IR nodes

Goals:

```text
represent flow control as durable Flow IR
persist node start/completion/failure events
connect Flow IR nodes to invocations/manifests/artifacts
make existing chain/parallel/loop/branch paths emit node events incrementally
```

Initial node types:

```text
CallNode
SendNode
SequenceNode
ParallelNode
MapNode
ReduceNode
BranchNode
LoopNode
GuardNode
ContextNode
ObserveNode
CheckpointNode
FinalNode
```

Acceptance criteria:

```text
existing flow.call remains durable as invocation
sequence/parallel/branch/loop produce NodeRun events
failed node can be inspected by nodeRun ref
Flow IR execution remains schema-validated
old flow/composite tests may be rewritten or quarantined when they assert obsolete private flow graph structure
```

---

### Phase 4 — Checkpoint, pause/resume/cancel, and subtree control

Goals:

```text
create explicit checkpoint boundaries
support pause/resume/cancel at safe boundaries
support subtree cancellation for nested runs
persist control state as events
make runtime honor durable pause/cancel state
```

Boundary rules:

```text
loop iteration boundary
recursive step boundary
child call completion boundary
checkpoint node boundary
reflection/replanning boundary
```

Acceptance criteria:

```text
runtime does not try to resume arbitrary JS stacks
pause/resume/cancel are durable events
cancel subtree prevents new child work below that subtree
resume uses checkpoint/frontier state
UI action cannot mutate state without runtime event
```

---

### Phase 5 — Budget ledger and policy integration

Goals:

```text
define budget event schema
track budget deltas per primitive
propagate scoped budgets to child ProgramRuns/NodeRuns
integrate policy decisions with budget exhaustion
project budget by run and subtree
```

Budget dimensions:

```text
maxIterations
maxDepth
maxCalls
maxFanout
maxParallelism
maxRuntimeMs
maxContextBytesRead
maxObservationBytes
maxToolCalls
```

Acceptance criteria:

```text
every durable primitive can consume/check budget
children inherit scoped budgets
budget exhaustion creates inspectable event and attention item
budget projection answers subtree consumption questions
```

---

### Phase 6 — Session binding and context handles

Goals:

```text
implement agent session binding events
support fresh/continue/fork/auto modes
make RLM child calls default to fresh sessions/contexts
implement ContextHandle object model
implement search/slice/chunk/peek events and projections
```

Acceptance criteria:

```text
session selection is logged as pam.agent_session.selected
ProgramRun can span coordinator/worker/reviewer/tester sessions
context handles are externalized and not dumped into prompts by default
context operations are budgeted and logged
session actions are inspection-only unless enough Pi metadata exists for mutation
```

---

### Phase 7 — Observation envelopes

Goals:

```text
define ObservationEnvelope schema
store observation metadata as custom entries
store model-visible observation summaries as custom_message only when needed
store raw outputs as artifact/context refs
add compact/expanded render projections
```

Acceptance criteria:

```text
parent receives compact summaries, not full child transcripts by default
observation includes refs, omittedBytes, childInvocationIds, status
large raw child output stays outside model context
```

---

### Phase 8A — Standard behavior foundation and Ralph-like loop

Goals:

```text
create standard behavior module namespace
implement one Ralph-like autonomous loop behavior over Flow IR
support iteration checkpointing, reflection cadence, completion guard, and task/checklist artifact
support pause/resume/cancel/status at checkpoint boundaries
```

Acceptance criteria:

```text
canonical autonomous loop is implemented outside the kernel
loop lowers to Flow IR and emits ordinary events
loop has targeted tests for checkpoint-per-iteration behavior
userspace can import or wrap the behavior
```

---

### Phase 8B — Recursive Ralph-like loops

Goals:

```text
allow a parent loop to spawn child ProgramRun/LoopRun instances
propagate inherited scoped budgets
reduce child observations into parent loop state
support pause/cancel subtree semantics
create attention for stalled/failed child loops
```

Acceptance criteria:

```text
recursive loop behavior uses nested ProgramRuns rather than a separate scheduler
subtree control is tested
budget inheritance is tested
child observation reduction is tested
```

---

### Phase 8C — RLM workspace MVP

Goals:

```text
implement RLM workspace/decomposition behavior over context handles and typed steps
make child calls default to fresh contexts/sessions
support frontier projection
support observation/reduction pipeline
budget recursive depth/calls/fanout/context reads
```

Acceptance criteria:

```text
RLM behavior is implemented outside the kernel
model-authored steps lower to validated typed steps or Flow IR
workspace/frontier projection has targeted tests
raw child outputs stay outside parent model context by default
```

---

### Phase 9A — Object ref, projection, and action foundation

Goals:

```text
implement PamObjectRef grammar and parsing for durable-flow objects
implement core PamObjectProjection service
implement PamObjectAction derivation and safe action runner foundation
ensure mutating actions call runtime services and append events
```

Acceptance criteria:

```text
object refs parse and format reliably
programRun/nodeRun/checkpoint/budget/context/observation refs inspect correctly
mutating action tests prove runtime-backed events
message fallback exists before TUI polish
```

---

### Phase 9B — ProgramRun / NodeRun topology and timeline

Goals:

```text
implement topology view/projection for ProgramRun and NodeRun
implement timeline view/projection for ProgramRun and NodeRun
implement lineage relation traversal for core durable-flow objects
```

Acceptance criteria:

```text
/pam topology-style projection works for ProgramRun
/pam timeline-style projection works for ProgramRun
lineage uses relation/projector data, not UI-only state
large graphs can be summarized or collapsed in tests/fixtures
```

---

### Phase 9C — Loop and RLM specialized views

Goals:

```text
implement loop status/control projections
implement RLM workspace/frontier/observation projections
implement budget/context/artifact inspectors needed by loops/RLM
```

Acceptance criteria:

```text
loop view shows iteration, checkpoint, completion, pause/cancel state, task artifact, next safe actions
RLM view shows root handles, frontier, child calls, observations, budget, failed/stalled branches
control actions remain runtime-backed
```

---

### Phase 9D — Renderers, autocomplete, and UI polish

Goals:

```text
implement pam-object-projection renderer
add compact tool renderers for durable flow outputs
add object ref autocomplete
polish attention-first /pam object shell where practical
```

Acceptance criteria:

```text
collapsed/expanded renderers show IDs, status, summary, relations, actions
autocomplete covers common durable-flow refs
UI polish does not introduce runtime state outside durable events
all modal views have non-interactive message fallback
```

---

### Phase 10 — Userspace migration and examples

Goals:

```text
migrate existing composite examples to durable programs where practical
show userspace agents using kernel primitives
show userspace programs importing standard behaviors
provide examples for Ralph-like loop and RLM workspace
```

Example targets:

```text
implement-with-review
parallel-review-and-test
recursive repo scout
long-session librarian / RLM-style session analyzer
looped implementation task with reflection cadence
```

Acceptance criteria:

```text
existing userspace agent definitions keep working
new examples demonstrate standard behavior imports
userspace does not need to know Pi custom-entry internals
```

---

### Phase 11 — Hardening, testing, and docs

Test areas:

```text
event append/read/replay
branch-aware projection
index rebuild
Flow IR node events
checkpoint/resume boundaries
pause/resume/cancel
budget propagation and exhaustion
session binding
context handle operations
observation compaction
Ralph-like loops
recursive Ralph-like loops
RLM workspace steps
UI action safety
attention derivation
manifest/replay eligibility
```

Docs to update:

```text
README usage examples
PAM SDK/program authoring docs
standard behavior docs
UI commands docs
migration notes for existing composite agents
```

Acceptance criteria:

```text
unit tests cover event/projector invariants
integration tests cover representative flows
manual UI smoke covers inspect/topology/timeline/loop/RLM views
failure cases produce attention items and inspectable projections
```

---

## 5. Proposed module layout

This is a starting point, not a final file map.

```text
src/kernel/
  events/
    types.ts
    schemas.ts
    projectors.ts
  execution-log/
    types.ts
    piSessionLog.ts
    meshStoreLog.ts
    dualLog.ts
  flow-ir/
    nodes.ts
    program.ts
    executor.ts
  runtime/
    programRun.ts
    nodeRun.ts
    checkpoints.ts
    budgets.ts
    sessions.ts
    contextHandles.ts
    observations.ts
  policy/
    guards.ts

src/projections/
  objectRefs.ts
  objectProjection.ts
  relations.ts
  timeline.ts
  topology.ts
  lineage.ts
  attention.ts
  actions.ts

src/std/
  loop/
    autonomousTask.ts
    recursiveTask.ts
  rlm/
    workspace.ts
    mapReduceContext.ts
  review/
    implementWithReview.ts
  debug/
    investigateFailure.ts

src/ui/
  objectShell.ts
  inspectView.ts
  attentionView.ts
  topologyView.ts
  timelineView.ts
  lineageView.ts
  loopView.ts
  rlmWorkspaceView.ts
  budgetView.ts
  contextView.ts
  actionRunner.ts
  renderers.ts
  completions.ts
```

Compatibility rule:

```text
Preserve existing public barrels where possible.
Add compatibility exports rather than breaking existing agent definitions.
```

---

## 6. API sketch

### Program definition

```ts
defineProgram({
  id: "repair-with-review",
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
});
```

### Execution log

```ts
interface PamExecutionLog {
  append(type: string, payload: Json): Promise<EntryRef>;
  read(filter?: EntryFilter): Promise<PamEvent[]>;
}
```

### Standard behavior usage

```ts
import { autonomousTask, rlmWorkspace } from "pam/std";

const loopProgram = autonomousTask({
  id: "implement-autonomously",
  maxIterations: 20,
  reflectEvery: 5,
  body: ...,
});

const rlmProgram = rlmWorkspace({
  id: "repo-rlm-analysis",
  maxDepth: 3,
  maxCalls: 50,
  allowedAgents: ["scout", "researcher", "oracle"],
});
```

---

## 7. UI/action safety rules

```text
UI state is never runtime state.
Projection state is never source of truth.
Mutating actions go through runtime services.
Runtime services append durable events.
Review/dangerous actions require confirmation.
Actions show object refs and active branch context.
Pause/resume/cancel occur only at safe boundaries.
Replay/rerun require manifest/replay evidence.
```

---

## 8. Open questions

1. Should current `run` become an alias/projection of `ProgramRun`, or remain distinct?
2. Is `flowGraph` a legacy object, a projection of `ExecutionGraph`, or both during migration?
3. Which relations must be persisted as semantic events versus always derived?
4. What exact Pi session metadata is required before enabling session fork/switch actions?
5. Should attention acknowledgements be global, per operator, per session, or per branch?
6. How much of the standard behavior API should be public/stable in the first release?
7. Should RLM `RecursiveStep` be represented as a specialized NodeRun type or separate projected object?
8. What is the minimum replay snapshot for ProgramRun and NodeRun rerun?
9. How should topology views collapse very large recursive fanout?
10. Should a separate event schema document be created before implementation starts?

---

## 9. Recommended first implementation slice

Start with the smallest vertical slice that proves the architecture:

```text
PiSessionExecutionLog
basic event envelope
ProgramRun/NodeRun started/completed events
branch-aware projector
simple sequence/call Flow IR node persistence
/pam inspect programRun:<id>
/pam timeline programRun:<id>
one Ralph-like loop standard behavior with checkpoint-per-iteration
pause/cancel at iteration boundary
```

This validates:

```text
Pi custom-entry durability
projection/index rebuild
Flow IR node events
standard behavior over kernel primitives
UI projection over durable state
runtime-backed actions
```

Only after this slice should PAM expand to recursive Ralph loops and RLM workspaces.
