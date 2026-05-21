# Decision log

## Confirmed decisions from prior/user context

### D1 — Build `pamLoop` on `flow.loop(...)`

Decision: accepted.

Rationale:

- `flow.loop(...)` already records durable loop iteration nodes/events, budgets, graph snapshots, and ProgramRun terminal events.
- The user explicitly selected this direction.
- This avoids duplicating loop runtime plumbing.

Evidence:

- `packages/pam/src/flow.ts` — `FlowRuntimeImpl.loop(...)`, `LoopOptions<T>`, `LoopResult<T>`.

### D2 — `pamLoop` replaces Ralph as the preferred abstraction

Decision: accepted.

Rationale:

- Ralph is a useful profile but not a generic model.
- New docs/API should direct users to `pamLoop(...)` for generic iterative orchestration.

Migration implication:

- `runRalphLikeLoop(...)` remains compatibility until parity and deprecation are safe.

### D3 — Ralph becomes a profile/use case of `pamLoop`

Decision: accepted.

Rationale:

- Ralph concepts map cleanly to typed input/state/work item/reducer semantics.
- Reflection/checklists are profile concerns, not core loop requirements.

### D4 — Core loop must support typed input/state/work item/program input/program output/final output

Decision: accepted.

Rationale:

- This matches existing PAM typed-agent/program direction.
- Existing `TypedSchema` support avoids a new schema system.

Evidence:

- `packages/pam/src/sdk/schema.ts` — `TypedSchema`, `normalizeSchema`, `toJsonSchema`, `z`.
- `packages/pam/src/programs/types.ts` — typed `TrustedProgramDefinition`.

### D5 — Reducer is explicit and required

Decision: accepted.

Rationale:

- Explicit reducers make state transitions reviewable, testable, and profile-independent.
- This generalizes `runRalphLikeLoop(...)`'s `state = result.state` behavior without Ralph-specific terminology.

## RFC recommendations

### R1 — Expose `pamLoop(...)` as a public SDK helper

Recommendation: accepted by this RFC.

Rationale:

- Standalone helper is easier to version than a new `FlowRuntime` method.
- It composes with any `FlowRuntime`, including future program-bound `ctx.flow`.

Alternative considered:

- Add only `flow.pamLoop(...)`.

Reason rejected for MVP:

- It expands the primitive runtime API and makes profiles feel like core flow methods.

### R2 — Add narrow flow substrate improvements

Recommendation: accepted by this RFC.

Required additions:

- expose loop `nodeRunId`/`nodeId` to body callbacks;
- add richer checkpoint and observation helpers;
- add program-bound flow terminal ownership;
- improve loop status propagation.

Rationale:

- These are minimal changes needed for `pamLoop` to preserve Ralph-level durable observability while still being built on `flow.loop(...)`.

### R3 — Use existing `TypedSchema` instead of a new schema layer

Recommendation: accepted by this RFC.

Rationale:

- PAM already normalizes Zod/JSON Schema through `packages/pam/src/sdk/schema.ts`.
- Program and agent definitions already use the same schema style.

### R4 — Do not add a generic built-in `std.pam.loop` in the MVP

Recommendation: accepted by this RFC.

Rationale:

- Generic loop callbacks cannot be represented safely as JSON input.
- Trusted TypeScript programs should call the SDK helper.

Possible later change:

- Add constrained built-in profile programs with fixed reducer strategies.

### R5 — Add `ctx.flow` to trusted program contexts

Recommendation: accepted by this RFC, but implement after flow substrate tests.

Rationale:

- First-class PAM programs should be able to host durable loops in the same `ProgramRun`.
- Existing trusted program runner needs terminal ownership protection.

## Rejected alternatives

### X1 — Use standalone Ralph extension directly

Rejected.

Rationale:

- It is outside PAM and uses file/task/follow-up mechanisms rather than PAM typed/durable program primitives.

### X2 — Build a separate PAM-Ralph clone first

Rejected.

Rationale:

- User clarified the goal is a generic `pamLoop`, not a Ralph clone.

### X3 — Build on `runRalphLikeLoop(...)`

Rejected.

Rationale:

- `runRalphLikeLoop(...)` is Ralph-specific and manually appends durable events.
- User explicitly chose the `flow.loop(...)` direction.

### X4 — Treat current `std.ralph.loop` as sufficient

Rejected.

Rationale:

- Current `std.ralph.loop` is a skeleton that updates `lastIteration`; it does not expose typed work-item/program/reducer semantics.

### X5 — Create a new durable loop scheduler/runtime subsystem

Rejected.

Rationale:

- Existing flow/program/kernel/projection layers are sufficient.
- A new subsystem would duplicate `ProgramRun`/`NodeRun` concepts and increase compatibility risk.

## Deferred decisions

### F1 — Exact profile catalog

Deferred profiles may include:

- Ralph compatibility;
- implement-with-review;
- batch implementation;
- investigation/debug loop;
- review queue;
- constrained agent-loop standard program.

### F2 — RLM migration

RLM workspace may eventually become a `pamLoop` frontier profile, but it has enough specialized context/budget/fanout behavior to deserve a separate migration plan.

### F3 — True resumable continuation

The design should store enough state/checkpoint metadata to support future reconstruction, but implementation should not promise true JS continuation until that entrypoint exists.
