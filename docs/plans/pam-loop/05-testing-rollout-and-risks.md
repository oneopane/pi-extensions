# 05 — Testing, rollout, migration, observability, rollback, and risks

## Testing strategy

Follow repository guidance from `TESTING.md` and the PAM package guide: cheapest deterministic proof first, package-local tests while iterating, no real models by default.

### Minimum targeted tests during implementation

Run from repository root unless noted.

```bash
cd packages/pam && bun test test/flow.test.ts
cd packages/pam && bun test test/pam-loop.test.ts
cd packages/pam && bun test test/program-run.test.ts
cd packages/pam && bun test test/std-loop.test.ts
cd packages/pam && bun test test/loop-rlm-projections.test.ts
```

### Typecheck gates

```bash
bun run typecheck:pam
bun run typecheck:test:pam
```

### Package gate

```bash
bun run test:pam
```

### Wider gate before larger handoff

```bash
bun run typecheck:src
bun run test:local-gate
```

Use `test:local-gate` only after narrow PAM tests pass, because it is broader and includes deterministic process-level checks.

## Test matrix

| Area | Required coverage |
|---|---|
| `flow.loop(...)` context | Body receives `nodeRunId`/`nodeId`; old body shape still works. |
| loop statuses | `succeeded`, `exhausted`, `failed`, `blocked`, `cancelled`, `paused`, `output_invalid`, and `timeout` are handled intentionally if included in final type. |
| budget behavior | `loopIterations` budget is still consumed once per attempted iteration. |
| checkpoints | Checkpoints can be associated with loop iteration `NodeRun`s. |
| observations | Observations can be associated with loop iteration `NodeRun`s. |
| `pamLoop` reducer | Reducer is the only state transition; final state matches expected history. |
| schema validation | Invalid input/state/work item/program input/program output/final output is reported at the correct boundary. |
| agent runner | `flow.call` result normalization preserves status, ids, structured output, and errors. |
| flow runner | `flow.chain`/`flow.parallel` can run inside a loop body without premature ProgramRun terminal events. |
| trusted program integration | `ctx.flow` produces nodes under the same `ProgramRun` and avoids duplicate terminal events. |
| Ralph profile | Compatibility behavior matches current `runRalphLikeLoop(...)` where promised. |
| projections | `/pam inspect programRun:<id>` equivalent projection includes generic loop sections. |
| docs/examples | Examples typecheck if imported/compiled. |

## Rollout plan

### Stage 1 — Add substrate improvements only

Ship additive `flow.loop(...)` context/status/checkpoint/observe/program-bound-flow changes first.

Why:

- isolates low-level durable compatibility risk;
- benefits future flow users even before `pamLoop`;
- gives tests a stable foundation.

Rollback:

- revert the additive flow changes if they break durable tests;
- no public `pamLoop` usage exists yet.

### Stage 2 — Add `pamLoop` SDK helper behind docs/examples

Ship `pamLoop(...)` exported from SDK with tests, but leave Ralph behavior unchanged.

Why:

- proves the generic abstraction independently;
- avoids coupling first release to Ralph migration.

Rollback:

- remove exports and helper if needed;
- existing Ralph/RLM behavior remains unchanged.

### Stage 3 — Add program integration

Expose `ctx.flow` to trusted programs and add a `pamLoop` program example.

Why:

- satisfies first-class PAM program usage;
- lets users define durable reusable loops with typed inputs/outputs.

Rollback:

- keep `ctx.flow` additive but stop documenting it if issues arise;
- trusted programs that do not use `ctx.flow` continue to work.

### Stage 4 — Add Ralph profile

Implement Ralph as a profile over `pamLoop`, with parity tests. Keep current `runRalphLikeLoop(...)` implementation until profile parity is confirmed.

Rollback:

- leave `runRalphLikeLoop(...)` unchanged;
- profile can remain experimental/internal.

### Stage 5 — Migrate `std.ralph.loop` and compatibility wrapper

Only after parity tests pass:

- change `std.ralph.loop` to call the Ralph profile;
- wrap/deprecate `runRalphLikeLoop(...)`;
- update docs to prefer `pamLoop`.

Rollback:

- restore `std.ralph.loop` standardRunner to call `runRalphLikeLoop(...)`;
- keep `pamLoop` available for generic users.

## Migration plan

### For PAM internals

- `flow.loop(...)` remains the low-level primitive.
- `runRalphLikeLoop(...)` becomes compatibility after migration.
- `std.ralph.loop` keeps its program id and input schema.
- RLM workspace remains separate unless a future RFC migrates it to a frontier profile.

### For userspace programs

Before:

```ts
import { runRalphLikeLoop } from "../src/sdk";
```

After:

```ts
import { pamLoop } from "../src/sdk";
```

Userspace should define typed input/state/work-item schemas and an explicit reducer. Ralph-specific APIs remain available while deprecated.

### For operators

No new command surface is required initially. Operators continue using:

```text
/pam run program <id|--path path>
/pam inspect programRun:<id>
/pam topology programRun:<id>
/pam timeline programRun:<id>
/pam monitor programRun:<id>
```

Generic `pamLoop` projection sections should appear in existing inspect/topology/timeline flows.

## Observability expectations

A healthy `pamLoop` run should expose:

- one `ProgramRunProjection`;
- one `NodeRunProjection` per loop iteration from `flow.loop(...)`;
- child invocation/run refs when the loop body calls agents/programs;
- `pam.loop.iteration_started` and `pam.loop.iteration_completed` events;
- optional checkpoints per iteration or on reducer changes;
- optional observations summarizing each work item;
- budget ledger consumption for loop iterations and child calls;
- flow graph snapshot with kind `loop`.

## Acceptance criteria

### Functional

- `pamLoop(...)` implements the conceptual pipeline: input → initial state → next item → map → run → reducer → repeat.
- The reducer is explicit and required.
- Work item/frontier representation is typed but not prescribed.
- Agent/flow execution uses existing `FlowRuntime` primitives.
- Program execution integration uses existing program services/runner with durable `ProgramRun`/`NodeRun` projections.

### Type and schema

- API supports TypeScript generics for input/state/work item/program input/program output/final output.
- API supports optional existing `TypedSchema` validation at all durable boundaries.
- Schema errors are reported consistently and tested.

### Durability

- Loop execution is visible through existing durable event/projection machinery.
- Checkpoints and observations can be associated with iteration nodes.
- Budgets and cancellation/pause semantics are preserved or explicitly documented.

### Migration

- `std.ralph.loop` remains callable by the same id.
- `runRalphLikeLoop(...)` remains exported during compatibility window.
- Docs identify `pamLoop(...)` as preferred and Ralph as a profile.

## Known risks

### Risk: duplicate ProgramRun terminal events

Trusted TypeScript programs currently append ProgramRun start/completion in `runLoadedProgram(...)`. If `ctx.flow` emits terminal events too, projections may show duplicate or conflicting terminal states.

Mitigation:

- add `terminalMode: "external"` to program-bound flows;
- add explicit tests that count terminal events.

### Risk: durable event compatibility breakage

Changing `flow.loop(...)` events can break projections/tests.

Mitigation:

- only add fields; do not remove existing payload fields;
- keep `nodeType: "loop.iteration"` stable unless a separate migration is planned;
- update projections to detect generic metadata without breaking Ralph/RLM sections.

### Risk: state snapshots become too large

Reducers may produce large state or raw model outputs.

Mitigation:

- default `snapshot` should be conservative (`summary` or `none` for large outputs);
- observations should store refs, not raw output;
- document artifact/context refs for large payloads.

### Risk: resume expectations exceed implementation

Checkpoints may make users expect full JavaScript continuation, but current PAM docs defer active continuation.

Mitigation:

- document that checkpoints are safe-boundary state records;
- keep `/pam resume` language aligned with existing event-only semantics unless true continuation is implemented.

### Risk: generic API becomes too abstract

A highly generic loop can be hard to adopt.

Mitigation:

- provide small runner adapters;
- provide a Ralph profile and at least one review/batch example;
- keep core semantics simple and reducer-centric.

### Risk: Ralph migration changes visible ids/sections

Existing tests and user expectations may rely on `std.ralph.iteration` node types or checkpoint ids.

Mitigation:

- migrate in stages;
- keep compatibility wrapper output shape;
- either preserve old ids in the Ralph profile or document/test the intentional changes.

## Rollback strategy

If `pamLoop` core causes issues after shipping:

1. Leave `flow.loop(...)` additive improvements if stable.
2. Revert SDK export of `pamLoop(...)` if necessary.
3. Keep `std.ralph.loop` pointing to existing `runRalphLikeLoop(...)` until migration is stable.
4. Revert projection additions independently if they misrender.
5. Do not remove existing durable events; only stop emitting new optional metadata.

## Implementation agent checklist

Before coding:

- [ ] Read `AGENTS.md`.
- [ ] Read `packages/pam/AGENTS.md`.
- [ ] Read `TESTING.md`.
- [ ] Re-read `packages/pam/src/flow.ts` and `packages/pam/src/std/autonomousLoop.ts`.
- [ ] Confirm current VCS status.

During coding:

- [ ] Keep changes atomic by phase.
- [ ] Do not modify unrelated packages.
- [ ] Add tests in the same change as behavior.
- [ ] Preserve existing public exports unless intentionally deprecating.
- [ ] Avoid raw generated artifacts in `.pi/`.

Before handoff:

- [ ] Run targeted PAM tests touched by the phase.
- [ ] Run `bun run typecheck:pam` and `bun run typecheck:test:pam` for runtime/API changes.
- [ ] Report skipped tests and why.
- [ ] Check `jj status 2>/dev/null || git status --short`.
