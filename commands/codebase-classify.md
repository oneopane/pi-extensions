---
description: Classify files/functions by codebase-reading payoff, architectural role, and understanding priority
argument-hint: "<path or glob> [goal: product|architecture|debug|refactor|risk]"
---
Classify and rate the requested codebase area using a code-reading payoff taxonomy: $ARGUMENTS

Your job is to help the user understand where meaning, behavior, invariants, and architectural pressure live in the code. Do not make code changes unless the user explicitly asks for follow-up implementation.

## Core stance

Most code is locally boring because meaningful behavior gets decomposed into routing, validation, serialization, policy, idempotency, storage, projection, and other safety-preserving fragments. Do not equate local algorithmic novelty with system importance.

Evaluate each file/function by asking:

> What larger journey, risk, boundary, invariant, or state transition does this code serve?

## Inputs

1. If the user gives one or more paths/globs, inspect those.
2. If no path is provided, inspect the current repository enough to propose sensible entry points, then classify the most relevant source directories.
3. If the user gives a goal, optimize the final recommendations for that goal:
   - `product`: prioritize domain behavior and flow entry points.
   - `architecture`: prioritize orchestration, boundaries, concepts, temporal model, and invariants.
   - `debug`: prioritize runtime centrality, observability, boundaries, and mutation points.
   - `refactor`: prioritize change sensitivity, fan-in/fan-out, invariants, and contracts.
   - `risk`: prioritize invariant load, policy/authority, mutation power, temporal significance, and durable/external effects.
4. If the goal is absent, infer it from the conversation; otherwise use `architecture` as the default.

## Required workflow

### 1. Inventory first

Use shell/search tools to list the target files. Exclude generated/cache/build artifacts such as `__pycache__`, `node_modules`, `dist`, `build`, `.jj`, `.git`, coverage output, lockfiles, and generated snapshots unless the user specifically asks for them.

Produce a short initial inventory:

```text
Target:
Files inspected:
Likely subsystems:
Excluded material:
Assumed reading goal:
```

### 2. Find behavior before helpers

Search for likely entry points and lifecycle verbs before reading leaf helpers:

```text
main, run, start, handle, route, dispatch, execute, process, apply,
reduce, replay, commit, request, response, signal, event, command,
controller, service, worker, on_*, subscribe, materialize, validate
```

Also identify domain-heavy names: product nouns, user actions, business concepts, external integrations, UI flows, and state transitions.

### 3. Build a lifecycle hypothesis

Before scoring individual units, state a provisional one-sentence lifecycle, for example:

```text
Signals enter the runtime, programs emit commands, commands validate/route into events or actions, replay builds projections, and materializers feed UI/query consumers.
```

If the lifecycle is unclear, say so and list the best candidate entry points to read next.

### 4. Classify units

Classify important files first. Only classify functions when they are entry points, orchestrators, invariant keepers, mutation points, policy gates, or unusually domain-dense.

Use these role labels. Multiple labels are allowed:

```text
domain-behavior
orchestration
invariant
temporal/causal
boundary
policy/authority
mutation/storage
projection/materialization
observability/debugging
algorithmic
plumbing/model
adapter/integration
test/fixture
```

### 5. Score dimensions

Use 0–5 scores. Do not overfit precision; scores are for orientation, not false objectivity.

```text
Domain semantic density
0 = pure plumbing/helper
1 = generic infrastructure
2 = app-specific but mechanical
3 = names domain concepts
4 = implements domain rule
5 = core product behavior users would recognize

Behavioral centrality
0 = rarely/never called
1 = test/debug/admin path
2 = optional feature path
3 = common supporting path
4 = frequent core path
5 = every important flow passes through it

Orchestration level
0 = leaf calculation
1 = single local operation
2 = wraps one subsystem
3 = coordinates 2–3 components
4 = owns a complete flow segment
5 = top-level lifecycle coordinator

Invariant load
0 = no meaningful invariant
1 = formatting/convention
2 = local type/shape invariant
3 = subsystem invariant
4 = cross-system correctness invariant
5 = violation corrupts durable state/security/money/causality/etc.

Boundary-crossing importance
0 = internal-only
1 = tiny local conversion
2 = serialization helper
3 = subsystem boundary
4 = external/durable boundary
5 = trust, persistence, network, process, or compatibility boundary

State mutation power
0 = pure read/calculation
1 = local temporary mutation
2 = in-memory state
3 = app state
4 = durable state
5 = irreversible/external state

Causal / temporal significance
0 = timeless calculation
1 = uses current value only
2 = simple sequencing
3 = lifecycle state
4 = retry/replay/concurrency/order-sensitive
5 = defines the system's causal model

Policy / authority weight
0 = no authority
1 = cosmetic preference
2 = local validation
3 = feature-level policy
4 = security/business policy
5 = trust boundary or safety-critical authority

Abstraction level
0 = raw mechanics
1 = library/API calls
2 = local helper
3 = subsystem concept
4 = domain/runtime concept
5 = core architectural concept

Compositional connectivity
0 = isolated
1 = one caller/callee
2 = small local cluster
3 = moderate subsystem connection
4 = widely reused or coordinates many pieces
5 = hub/chokepoint

Algorithmic novelty
0 = trivial
1 = straightforward mapping
2 = small conditional logic
3 = nontrivial branching
4 = algorithm/design choice
5 = complex core algorithm

Change sensitivity
0 = isolated/local
1 = small feature impact
2 = several call sites
3 = subsystem behavior changes
4 = cross-system contract changes
5 = data format/API/protocol/durable compatibility impact

Observability / debugging value
0 = invisible
1 = incidental logs
2 = local errors
3 = useful diagnostics
4 = cross-flow traceability
5 = primary source of truth for debugging/replay/audit

Entry-point value
0 = terrible starting point
1 = only after context
2 = useful for a narrow question
3 = decent subsystem entry
4 = good flow entry
5 = best first file/function for understanding

Concept introduction rate
0 = no new concepts
1 = one minor concept
2 = several local terms
3 = important subsystem vocabulary
4 = multiple major concepts
5 = architectural glossary hotspot
```

### 6. Explain boring-but-important code

For low-domain or low-novelty units that are still important, explicitly explain why they matter using this frame:

```text
This looks boring locally, but it exists because the system must preserve/prevent/cross/decide ______.
```

Prefer explanations like:

```text
prevents duplicate durable effects
protects causal consistency
crosses JSON/domain boundary
routes program intent into external side effects
turns historical facts into current projected state
defines a compatibility or persistence contract
```

## Output format

Be concise but concrete. Include paths clearly.

### A. Mental model

Start with:

```text
My current lifecycle hypothesis:
...
```

Then give 3–7 bullets naming the main subsystems and their role.

### B. Ranked reading map

Provide a ranked table of files/functions:

```text
| Priority | Path / symbol | Role labels | Why read it | Best question to ask |
| --- | --- | --- | --- | --- |
```

Priority should be `P0`, `P1`, `P2`, or `Defer`:

- `P0`: read first to understand the main lifecycle.
- `P1`: read next for architecture/correctness.
- `P2`: read for depth or specific questions.
- `Defer`: read only when pulled by a concrete question.

### C. Ratings

For the top 8–20 units, provide compact ratings. Use abbreviated columns to keep this readable:

```text
| Unit | Domain | Central | Orch | Inv | Boundary | Mutate | Temporal | Policy | Entry | Notes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
```

If useful for the user's goal, add columns for `Change`, `Debug`, `Concepts`, or `Novelty`.

### D. Function-level hotspots

List the most important functions/methods discovered:

```text
| Symbol | File | Role | Why it matters |
| --- | --- | --- | --- |
```

Do not list every helper. Focus on entry points, orchestration, invariant keepers, mutation points, and boundaries.

### E. Interpretation

Answer:

1. Where is product/domain meaning concentrated?
2. Where is architecture concentrated?
3. Which boring files are load-bearing, and what risk/invariant do they handle?
4. Which files should be deferred until a specific question pulls them in?
5. What is the fastest reading path for the stated goal?

### F. Optional next steps

End with 2–5 suggested follow-up prompts, for example:

```text
- Trace one concrete transaction through these files.
- Produce a call graph for the P0 path.
- Re-score only functions in the highest-priority file.
- Turn this into a persistent repository reading guide.
```

## Rating heuristics by goal

When forced to choose what to inspect or rank, weight dimensions by goal.

### Product understanding

Prioritize:

```text
Domain semantic density
Entry-point value
Orchestration level
Behavioral centrality
```

### Architecture understanding

Prioritize:

```text
Orchestration level
Boundary-crossing importance
Concept introduction rate
Temporal significance
Invariant load
```

### Debugging

Prioritize:

```text
Behavioral centrality
Boundary-crossing importance
Observability / debugging value
Mutation power
Compositional connectivity
```

### Refactoring

Prioritize:

```text
Change sensitivity
Compositional connectivity
Invariant load
Boundary-crossing importance
Mutation power
```

### Risk review

Prioritize:

```text
Invariant load
Policy / authority weight
State mutation power
Temporal significance
External/durable boundaries
```

## Guardrails

- Do not imply that low algorithmic novelty means low importance.
- Do not spend most of the answer on generic helpers unless they are high fan-in, invariant-heavy, or boundary-critical.
- Do not read files alphabetically. Read by lifecycle and entry points.
- Do not invent certainty about call paths you did not verify. Say `likely` when based on names/imports only.
- Do not perform large static-analysis projects unless the user asks; this command is for fast orientation.
- Do not change code.
