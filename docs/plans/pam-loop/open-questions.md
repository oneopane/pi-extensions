# Open questions

## Blocking before implementation

### 1. Exact public name: `pamLoop` vs `runPamLoop`

Recommendation: export `pamLoop(...)` as the primary name because the user-requested abstraction is `pamLoop`. If an imperative alias is desired, add `runPamLoop` later.

Why it matters: naming affects SDK docs and examples.

### 2. Should `paused` become a public `RunProgramResult` status?

Recommendation: yes, if `flow.loop(...)` and `pamLoop(...)` can return paused at a durable boundary. `ProgramRunProjection` already supports `paused`.

Risk: existing consumers may assume `RunProgramResult.status` does not include `paused`. This is additive at TypeScript level but may require UI/tool output updates.

### 3. How much should `flow.loop(...)` status propagation change?

Recommendation: add an explicit loop status union and test each status. Current behavior ignores `output_invalid` as terminal because it only breaks on `failed`, `blocked`, and `cancelled`.

Risk: changing status semantics can affect existing flows that return arbitrary objects with a `status` field.

Mitigation: only treat known terminal statuses as terminal; preserve success/exhaustion behavior.

### 4. Should `FlowRuntime.observe(...)` be part of the public SDK?

Recommendation: yes, but keep it a thin durable observation wrapper. It is generally useful for flow authors and necessary for `pamLoop` to avoid manual event append code.

Alternative: keep observation internal and let `pamLoop` accept an execution log, but that would leak lower-level kernel concerns into the helper.

### 5. How should trusted TypeScript `ctx.flow` terminal ownership work?

Recommendation: add program-bound flow `terminalMode: "external"`. The trusted program runner remains responsible for outer start/completion, while `ctx.flow` records child nodes.

Risk: this touches core program execution semantics. It should land in a separate phase with focused tests that count terminal events.

### 6. Should a generic built-in `std.pam.loop` program exist in MVP?

Recommendation: no. A generic loop requires trusted callbacks for `next`, `map`, `run`, and `reduce`; those cannot be safely represented as JSON input.

Possible later addition: a constrained `std.pam.agent-loop` profile with a JSON-configured queue, agent id, and built-in reducer strategy.

### 7. Should Ralph profile preserve exact checkpoint/observation ids?

Recommendation: preserve ids where feasible for compatibility tests. If generic `flow.loop(...)` node ids make exact preservation awkward, document and migrate tests intentionally.

Risk: external users may rely on deterministic ids from `runRalphLikeLoop(...)`.

## Non-blocking / later questions

### 1. Should `FlowRuntime` get a convenience `pamLoop(...)` method?

Recommendation: defer. The standalone helper is enough for MVP and keeps `FlowRuntime` focused on primitives.

### 2. Should RLM workspace migrate to a `pamLoop` profile?

Recommendation: defer. RLM is useful evidence for frontier semantics, but migrating it is separate work with context-handle and fanout/depth budget details.

### 3. Should reflection be a first-class `pamLoop` feature?

Recommendation: no. Reflection should be modeled as a profile-generated work item, a reducer side effect, or a nested flow call.

### 4. Should `pamLoop` include built-in concurrency over work items?

Recommendation: not in the first implementation. Use `flow.parallel(...)` inside the `run` callback when a single work item fans out. A future `pamBatchLoop` profile can add queue-level concurrency.

### 5. Should `pamLoop` support resumable reconstruction from checkpoints?

Recommendation: not in MVP. Store enough state/frontier metadata to make this possible later, but do not claim it until implemented.

### 6. Should `pamLoop` write model-visible custom messages?

Recommendation: no initially. Use durable observations and existing projections. Model-visible observation summaries remain deferred in current PAM docs.

### 7. Should program runner support parent/child ProgramRun lineage for nested program calls?

Recommendation: yes eventually, especially for `pamLoopProgramRunner(...)`, but it can be second phase after agent/flow runners.

### 8. Should schema validation failures throw or return `output_invalid`?

Recommendation: return/record `output_invalid` for contract boundary failures when possible, and throw only for unexpected internal exceptions. This aligns with structured output semantics in `flow.call(...)`.
