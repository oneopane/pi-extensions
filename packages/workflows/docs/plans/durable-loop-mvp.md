---
plan: durable-loop-mvp
status: draft
owner: pi-dynamic-workflows maintainers
last-updated: 2026-06-11
validation: npm test
default-vcs: jj
---

This plan implements a minimal durable `loop(...)` primitive for `pi-dynamic-workflows` (PDW). It assumes scripts are trusted personal-use workflow code, but canonical loop state must still be mutated only through extension-owned storage and validation. The baseline prerequisite is the current PDW runtime: a `workflow` tool that evaluates deterministic JavaScript, injects globals such as `agent`, `parallel`, and `pipeline`, and runs subagents through fresh in-memory Pi sessions.

## Before starting

Read these files before changing code:

- `README.md` — current user-facing PDW model, globals, limitations, and development commands.
- `package.json` — npm scripts, exports, package files, peer dependencies, and dependency style.
- `src/workflow.ts` — metadata parsing, VM context construction, existing `agent`/`parallel`/`pipeline` implementations, runtime callbacks, and result shape.
- `src/agent.ts` — fresh in-memory subagent session creation, coding-tool setup, structured output integration, and abort handling.
- `src/workflow-tool.ts` — Pi tool schema, prompt guidance, streamed progress bridge, abort handling, and current direct-agent-count guard.
- `src/display.ts` — workflow snapshot model and compact renderer that will need loop-aware additions.
- `src/structured-output.ts` — terminating structured-output tool behavior for agent action schemas.
- `src/index.ts` — public exports to extend for loop types/helpers.
- `types/workflow.d.ts` — editor IntelliSense globals to extend with `loop` and loop action types.
- `tests/workflow-runtime.test.ts`, `tests/workflow-parser.test.ts`, `tests/workflow-tool.test.ts`, `tests/workflow-display.test.ts` — current coverage style and expectations.
- `tsconfig.json`, `biome.json`, `.github/workflows/ci.yml` — TypeScript scope, formatting/lint rules, and CI validation.

## Architectural/product claim

> PDW can support Ralph-style autonomous/semi-autonomous implementation loops with one generic durable primitive, `loop({ initialState, route, reduce, policy })`, without hardcoding iteration kinds such as implementation, validation, review, checkpointing, or commit.

The extension owns durability, state validation, event persistence, action execution, tool profiles, replay, and progress rendering. The workflow script owns loop policy by defining a fixed state schema in `meta`, a synchronous `route(state)` callback that returns the next action, and a synchronous `reduce(state, event)` callback that derives the next state.

## Agent execution rules

- Execute steps in order unless dependencies explicitly allow parallel work.
- Do not begin a dependent step until prerequisite acceptance criteria pass or are explicitly deferred in the plan.
- After each step, run validation appropriate to the scope, update `docs/progress.md` when status/risk/milestone distance changes, add spike/decision records for architectural decisions, and inspect `jj status`.
- Do not commit unless explicitly asked.
- Stop if validation fails and report the failure before continuing.
- Treat existing PDW behavior as compatibility-critical: existing `agent`, `parallel`, and `pipeline` workflows must continue to pass current tests.
- Do not edit generated `dist/` files by hand. Let `npm run build` produce build output if release artifacts are needed.
- Keep the MVP generic. Do not introduce Ralph-specific domain objects, approval gates, worktree isolation, or hardcoded iteration kinds in this implementation slice.

## Ground rule for every step

- Work from `agent/extensions/pi-dynamic-workflows/` unless a command explicitly targets the parent repo.
- Default validation for completed code steps: `npm test` from `agent/extensions/pi-dynamic-workflows/`.
- For smaller checkpoints, use `npm run check`, `npm run build`, and `npm run test:unit` as appropriate; final acceptance requires `npm test`.
- Inspect `jj status` from the parent worktree and, if relevant, also inspect Git status inside `agent/extensions/pi-dynamic-workflows/` because this extension is its own Git checkout.
- Update `README.md` and `types/workflow.d.ts` whenever the script-facing API changes.
- Add or update tests before relying on behavior in later steps.
- If `docs/progress.md` is absent, either create an extension-local progress note only when asked, or record in validation evidence why no progress document was updated.

## Confirmed implementation decisions

- Add `loop(...)` as a workflow global alongside `agent`, `parallel`, and `pipeline`.
- Use trusted-script semantics. Do not attempt to turn Node `vm` into a hardened untrusted-code sandbox in this milestone.
- Require durable loop state shape to be announced before script execution via `meta.durable.loop.stateVersion` and `meta.durable.loop.stateSchema`.
- Validate `initialState`, persisted state, and every reducer output against the declared state schema.
- Persist callbacks nowhere. Persist script/run metadata, event log, action records, results, and state snapshots; recreate callbacks by rerunning the same script.
- Keep `route(state)` and `reduce(state, event)` synchronous and side-effect-free by contract.
- Support only `agent`, `complete`, `blocked`, and `failed` loop actions in the MVP.
- Treat `kind` as an opaque user-defined string; do not build iteration kinds into the extension.
- Add tool profiles: `read`, `verify`, and `write`.
- Enforce `read` mode with read-only tools. Treat `verify` as validation-capable but not a perfect sandbox because shell commands can mutate files. Treat incomplete `write` actions as unsafe to retry automatically.
- Store MVP loop files under `.pdw/loops/<safe-loop-key>/` in the workflow cwd.
- Do not implement approval gates, parallel loop actions, SQLite, migrations, worktree isolation, or Ralph adapters in the MVP.

## Forbidden shortcuts

- Do not hardcode `implement`, `validate`, `review`, `checkpoint`, `commit`, Ralph, or objective semantics into the loop runtime.
- Do not let workflow scripts write `.pdw` files directly.
- Do not skip state schema validation because tests happen to pass.
- Do not persist JavaScript callbacks or attempt to serialize closures.
- Do not auto-retry incomplete `write` actions.
- Do not silently reuse an action when the stored action hash conflicts with the routed action.
- Do not make `tools` additive for read-only loop actions; read mode must replace full coding tools.
- Do not remove or break existing `agent`, `parallel`, or `pipeline` behavior.
- Do not rely on `dist/` as source of truth.
- Do not introduce a database dependency until the file-backed store abstraction proves insufficient.

## Step checklist

| Step | Status | Depends on | Primary outputs |
| --- | --- | --- | --- |
| Step 1 — Finalize loop API contracts and parser metadata | Not started | None | `WorkflowMeta` durable metadata, loop API notes/tests |
| Step 2 — Add schema, stable hashing, and safe key utilities | Not started | Step 1 | `src/schema.ts`, `src/stable-json.ts`, utility tests |
| Step 3 — Add loop types and file-backed store | Not started | Steps 1-2 | `src/loop-types.ts`, `src/loop-store.ts`, store tests |
| Step 4 — Add tool profiles and replaceable subagent tools | Not started | Step 1 | `src/tool-modes.ts`, `WorkflowAgent.run()` replacement semantics, mode tests |
| Step 5 — Implement loop runtime and durable agent actions | Not started | Steps 2-4 | `src/loop.ts`, runtime tests, unknown-write-side-effects behavior |
| Step 6 — Integrate `loop` into `runWorkflow` and the workflow tool | Not started | Step 5 | VM global injection, run result counters, relaxed direct-agent guard |
| Step 7 — Add loop-aware display, ambient types, exports, and docs | Not started | Step 6 | `src/display.ts`, `types/workflow.d.ts`, `src/index.ts`, `README.md` |
| Step 8 — Add end-to-end fixtures and acceptance coverage | Not started | Steps 1-7 | comprehensive tests, example workflow, final validation evidence |

## Phase 0 — Baseline and contracts

# Step 1 — Finalize loop API contracts and parser metadata

## Description

Define the durable loop MVP contract in code before implementing storage/runtime behavior. Extend PDW metadata to allow `meta.durable.loop.stateVersion` and `meta.durable.loop.stateSchema`, define the expected `loop(spec)` script API, and add tests that prove metadata parsing accepts literal durable loop configuration while preserving existing parser restrictions.

## Dependencies

None.

## Inputs / files to read

- `src/workflow.ts:7-18` for current `WorkflowMeta`.
- `src/workflow.ts:228-360` for literal metadata parsing and validation.
- `tests/workflow-parser.test.ts` for parser test style.
- `types/workflow.d.ts` for existing ambient workflow globals.
- `README.md` for documented script-shape requirements.

## Outputs / files to change

- `src/workflow.ts` — extend `WorkflowMeta` and metadata validation.
- `tests/workflow-parser.test.ts` — add durable metadata acceptance/rejection tests.
- Optionally `src/loop-types.ts` stub if the type definitions are clearer outside `workflow.ts`.

## Decision context

The state schema must be announced before script execution so durable runs can validate state shape, compare schema/version with persisted manifests, and block accidental replay across incompatible state shapes. PDW already has a literal-only `meta` parser, which is the right enforcement point.

## Recommendation

Add a narrow metadata shape:

```ts
interface WorkflowMeta {
  name: string;
  description: string;
  whenToUse?: string;
  phases?: WorkflowMetaPhase[];
  durable?: {
    loop?: {
      stateVersion: string;
      stateSchema: unknown;
    };
  };
}
```

Do not add loop runtime behavior in this step. Keep this step limited to contract parsing and validation.

## Execution steps

1. Extend TypeScript interfaces for durable loop metadata.
2. Update `validateMeta()` to require `stateVersion` as a non-empty string when `durable.loop` is present and require `stateSchema` to be an object.
3. Ensure the existing literal evaluator accepts JSON-Schema-like object literals under `meta.durable.loop.stateSchema` without enabling computed keys, spreads, methods, or prototype hazards.
4. Add parser tests for:
   - valid durable loop metadata;
   - missing `stateVersion`;
   - missing `stateSchema`;
   - non-object `stateSchema`;
   - existing parser restrictions still applying inside durable metadata.
5. Run focused parser tests, then `npm test` if the change touches shared parser behavior.

## Acceptance criteria

- `parseWorkflowScript()` returns durable loop metadata for a valid script.
- Invalid durable loop metadata fails before workflow execution.
- Existing parser tests continue to pass.
- No runtime behavior changes yet.

## Stop conditions

- Stop if JSON Schema keywords needed for state schemas cannot be represented by the literal metadata evaluator without weakening existing parser safety.
- Stop if durable metadata validation would require a heavy validator before Step 2.

## Validation evidence

- [ ] `npm run test:unit -- tests/workflow-parser.test.ts` or equivalent focused unit command passed.
- [ ] `npm test` passed or was deferred with reason.
- [ ] `jj status` inspected.
- [ ] No docs/progress update needed, or progress update recorded.

## Phase 1 — Validation, hashing, and persistence foundation

# Step 2 — Add schema, stable hashing, and safe key utilities

## Description

Introduce reusable utility modules for JSON-schema validation, stable JSON serialization/hashing, and filesystem-safe loop/action keys. These utilities de-risk the store and runtime by making schema enforcement and compatibility checks deterministic.

## Dependencies

Step 1.

## Inputs / files to read

- `package.json` for dependency policy and npm scripts.
- `tsconfig.json` for included source paths.
- `biome.json` for style constraints.
- `src/structured-output.ts` for existing schema handling expectations.
- `tests/*` for unit-test conventions.

## Outputs / files to change

- `src/schema.ts` — validate state schema and state values.
- `src/stable-json.ts` — stable stringify, `sha256Json`, `safeKey` helpers.
- `package.json`, `package-lock.json` — add a JSON Schema validator dependency if needed, preferably `ajv`.
- `tests/loop-schema.test.ts` or utility-specific tests.

## Decision context

PDW currently relies on TypeBox/Pi validation for tool schemas but does not expose a general-purpose local schema validator. The loop runtime needs to validate arbitrary JSON-Schema-like state values after `initialState` and every reducer output.

## Recommendation

Use a small, explicit validation helper around `ajv` unless an already-installed package provides the needed JSON Schema validation cleanly. Keep helper APIs internal and narrow:

```ts
validateLoopStateSchema(schema: unknown): void;
validateLoopState(schema: unknown, value: unknown, label: string): void;
stableStringify(value: unknown): string;
sha256Json(value: unknown): string;
safeKey(value: string): string;
```

## Execution steps

1. Inspect available dependencies and decide whether to add `ajv`.
2. Implement stable serialization that sorts object keys and handles JSON-compatible values.
3. Implement SHA-256 hashing with Node `crypto`.
4. Implement conservative safe key conversion for loop and action names; preserve readability but remove path separators and hazardous names.
5. Implement state schema validation helpers.
6. Add tests for stable object key ordering, arrays, primitive values, safe key collisions/hazards, valid state, invalid state, and `additionalProperties: false` typo protection.
7. Run utility tests and `npm test`.

## Acceptance criteria

- State validation fails with useful messages when required fields are missing or extra fields violate `additionalProperties: false`.
- Stable hashes are deterministic across object key order.
- Safe keys cannot escape `.pdw/loops/<loop>/` via path traversal.
- Utilities are internal and do not change current public API.

## Stop conditions

- Stop if adding `ajv` creates dependency or module-resolution conflicts.
- Stop if schema validation behavior diverges from the JSON Schema subset expected by workflow users; document the subset before continuing.

## Validation evidence

- [ ] Utility tests passed.
- [ ] `npm test` passed or was deferred with reason.
- [ ] Dependency changes reviewed in `package-lock.json`.
- [ ] `jj status` inspected.

# Step 3 — Add loop types and file-backed store

## Description

Create the durable storage layer for loops without yet wiring it into the VM runtime. The store owns manifests, event logs, state snapshots, action records, and result files under `.pdw/loops/<safe-loop-key>/`.

## Dependencies

Steps 1-2.

## Inputs / files to read

- `src/workflow.ts:63-225` for run-level context that will provide cwd/meta/script later.
- `src/index.ts` for future exports.
- `.gitignore` for whether `.pdw/` should be ignored or documented.
- `tests/workflow-runtime.test.ts` for in-memory/fake runtime test patterns.

## Outputs / files to change

- `src/loop-types.ts` — `LoopSpec`, `LoopAction`, `AgentAction`, `LoopEvent`, `LoopPolicy`, store record types.
- `src/loop-store.ts` — file-backed `LoopStore`.
- `tests/loop-store.test.ts` — store creation, load, append, commit, conflict, and unknown-write tests.
- `.gitignore` — add `.pdw/` if runtime state should remain local and untracked.

## Decision context

The MVP should not require SQLite. A file store is sufficient if all writes go through one store abstraction and use atomic write patterns. The store must make replay inspectable and allow future migration to SQLite without changing the script-facing API.

## Recommendation

Use this layout:

```text
.pdw/loops/<safe-loop-key>/
  manifest.json
  events.jsonl
  state.json
  actions/<safe-action-key>.json
  results/<safe-action-key>.json
```

Manifest fields should include loop key, workflow name, state version, state schema hash, script hash, cwd, status, created/updated timestamps, and revision. State snapshots should include revision plus reducer state. Action records should include key, kind, mode, status, action hash, timestamps, and result refs.

## Execution steps

1. Define type contracts for loop actions and events.
2. Implement `LoopStore.loadOrCreate()` with schema/version/hash checks.
3. Implement append-only `events.jsonl` writes.
4. Implement atomic JSON writes for `manifest.json`, `state.json`, action records, and result records.
5. Implement action lookup by key and action-hash compatibility checks.
6. Implement detection of incomplete `write` actions from persisted action records.
7. Add tests using temporary directories; do not write into the real project `.pdw` during tests.
8. Decide whether to add `.pdw/` to `.gitignore`; if yes, document why.

## Acceptance criteria

- A new loop creates the expected file layout.
- Reopening an existing loop loads the latest state and manifest.
- State schema/version mismatches block resume.
- Same action key with a different action hash fails loudly.
- Incomplete write actions are detectable before retry.
- Tests isolate temp storage and leave no project artifacts.

## Stop conditions

- Stop if atomic file writes cannot be made reliable enough with the current runtime constraints.
- Stop if `.pdw/` tracking policy is unclear; ask whether durable state should be local-only or optionally committed.

## Validation evidence

- [ ] Store tests passed.
- [ ] `.gitignore` decision recorded.
- [ ] `npm test` passed or was deferred with reason.
- [ ] `jj status` inspected.

## Phase 2 — Subagent modes and loop runtime

# Step 4 — Add tool profiles and replaceable subagent tools

## Description

Make loop action modes enforceable by allowing subagent runs to replace, not merely extend, the base tool set. Add helper profiles for `read`, `verify`, and `write`.

## Dependencies

Step 1; can proceed in parallel with Step 3 after contracts are stable.

## Inputs / files to read

- `src/agent.ts:14-30` for `WorkflowAgentOptions` and `AgentRunOptions`.
- `src/agent.ts:36-68` for base tools and custom tool composition.
- `src/structured-output.ts` for adding structured-output tool after profile selection.
- Pi exports for `createReadOnlyTools`, `createBashToolDefinition`/`createBashTool`, and `createCodingTools` as needed.

## Outputs / files to change

- `src/tool-modes.ts` — tool profile creation.
- `src/agent.ts` — support `replaceTools?: boolean` or equivalent profile injection.
- `tests/loop-tool-modes.test.ts` or additions to runtime tests.

## Decision context

Current `WorkflowAgent.run()` builds tools as `[...baseTools, ...(options.tools ?? [])]`, so passing read-only tools would not remove `bash`, `edit`, or `write`. Loop `mode: "read"` must actually replace tools.

## Recommendation

Add `replaceTools?: boolean` to `AgentRunOptions`. When true, use `options.tools` as the base set before adding `structured_output`. Implement profiles:

- `read`: `createReadOnlyTools(cwd)`.
- `verify`: read-only tools plus bash, if a clean exported bash tool factory is available; otherwise document temporary behavior and keep verify equivalent to read until bash-only composition is reliable.
- `write`: `createCodingTools(cwd)`.

## Execution steps

1. Inspect Pi tool factory exports from the installed dependency and choose the safest bash-only construction path.
2. Implement `createToolsForMode(cwd, mode)`.
3. Modify `WorkflowAgent.run()` so `replaceTools: true` replaces base tools while preserving structured output behavior.
4. Add tests with a fake or inspectable tool list to verify read mode excludes `bash`, `edit`, and `write`.
5. Ensure existing `WorkflowAgent` behavior is unchanged when `replaceTools` is omitted.

## Acceptance criteria

- Existing subagent behavior remains unchanged by default.
- Loop code can run a subagent with read-only tools.
- Structured output remains available in all modes when an action schema is provided.
- Tests prove replacement semantics and default additive semantics.

## Stop conditions

- Stop if `verify` cannot be implemented without accidentally exposing edit/write tools; defer verify or document it as read-only for MVP rather than shipping a misleading profile.
- Stop if `replaceTools` breaks existing direct `agent()` workflows.

## Validation evidence

- [ ] Tool-mode tests passed.
- [ ] Existing workflow runtime tests passed.
- [ ] `npm test` passed or was deferred with reason.
- [ ] `jj status` inspected.

# Step 5 — Implement loop runtime and durable agent actions

## Description

Add the host-side `loop` runtime that receives VM callbacks, loads/creates durable store state, calls `route(state)`, executes actions, calls `reduce(state, event)`, validates next state, commits events/state/results, and repeats until a terminal action or policy limit.

## Dependencies

Steps 2-4.

## Inputs / files to read

- `src/workflow.ts:78-137` for current direct `agent()` behavior and failure semantics.
- `src/agent.ts` for subagent run behavior.
- `src/loop-store.ts`, `src/loop-types.ts`, `src/schema.ts`, `src/tool-modes.ts` from previous steps.
- `tests/workflow-runtime.test.ts` for fake-agent patterns.

## Outputs / files to change

- `src/loop.ts` — `createLoopRuntime()` and action execution.
- `tests/loop-runtime.test.ts` — route/reduce, resume, cached action, failure, policy, and unknown-write-side-effects coverage.
- Possible shared helper extracted from `src/workflow.ts` for agent execution callbacks.

## Decision context

The loop should work like `parallel` in that scripts pass callbacks to a host primitive. The difference is that `loop` is durable and stateful. The callbacks are recreated on resume by rerunning the script; the store carries durable state.

## Recommendation

Implement `createLoopRuntime()` with explicit runtime options:

```ts
createLoopRuntime({
  meta,
  scriptHash,
  cwd,
  signal,
  session,
  storeRoot,
  agentRunner,
  onAgentStart,
  onAgentEnd,
  onLoopEvent,
  log,
})
```

Support only these MVP action types:

- `{ type: "agent", key, kind, mode, label, prompt, schema?, version? }`
- `{ type: "complete", result }`
- `{ type: "blocked", reason, result? }`
- `{ type: "failed", reason, result? }`

## Execution steps

1. Implement loop spec validation: key, initialState, route function, reduce function, optional policy.
2. Require `meta.durable.loop` when `loop()` is called.
3. Load/create store with initial state and schema hash.
4. Validate loaded state before every `route(state)`.
5. Validate routed action shape and structured cloneability.
6. For terminal actions, persist loop status and return a compact terminal result.
7. For agent actions:
   - check stored action compatibility;
   - return cached completed results when action hash matches;
   - block on incomplete write action if policy requires;
   - persist action started;
   - run a fresh `WorkflowAgent.run()` with tools selected by mode;
   - persist result and completion event;
   - produce reducer event.
8. Call reducer synchronously, validate output state, and commit state.
9. Enforce `maxActions`/`maxIterations` policy.
10. Add tests for first run, rerun/resume, cached action reuse, reducer validation failure, action conflict, read action retry, write action unknown-side-effects block, blocked action, failed action, and policy exhaustion.

## Acceptance criteria

- `loop()` can execute a simple extract-plan style agent action and commit state.
- Rerunning the same script with the same loop key resumes from persisted state.
- Completed action keys are not re-executed when action hash matches.
- A changed action for the same key fails loudly.
- Incomplete write action blocks automatic continuation.
- Reducer output that violates the declared state schema fails before commit.
- Existing direct `agent`, `parallel`, and `pipeline` runtime tests still pass.

## Stop conditions

- Stop if VM callback invocation cannot preserve synchronous route/reduce expectations.
- Stop if failure semantics are unclear for direct `agent()` versus loop agent action; direct `agent()` may keep returning `null`, but loop actions should persist failed events and honor policy.
- Stop if cached action reuse could hide schema/prompt/action changes.

## Validation evidence

- [ ] `tests/loop-runtime.test.ts` passed.
- [ ] Existing workflow runtime tests passed.
- [ ] `npm test` passed or was deferred with reason.
- [ ] `jj status` inspected.

## Phase 3 — Workflow integration and user surface

# Step 6 — Integrate `loop` into `runWorkflow` and the workflow tool

## Description

Expose the loop runtime inside workflow scripts by injecting `loop` into the VM context, tracking loop action counts in workflow results, and relaxing the workflow tool’s requirement that scripts call direct `agent()` at least once.

## Dependencies

Step 5.

## Inputs / files to read

- `src/workflow.ts:63-225` for runtime state, VM context, and result construction.
- `src/workflow-tool.ts:76-176` for tool execution and direct-agent guard.
- `tests/workflow-runtime.test.ts`, `tests/workflow-tool.test.ts`.

## Outputs / files to change

- `src/workflow.ts` — inject `loop`, add `onLoopEvent`, loop counters, and result fields.
- `src/workflow-tool.ts` — pass loop callbacks, update guard/result text/details.
- `tests/workflow-runtime.test.ts` — loop global availability tests if not covered elsewhere.
- `tests/workflow-tool.test.ts` — prompt/guideline or guard tests.

## Decision context

The current tool assumes a valid workflow must call direct `agent()`. A loop workflow may call only `loop()`, and the loop may reuse cached actions or return blocked/completed state without launching a new subagent on a particular run.

## Recommendation

Add `loopActionCount` and/or `loopCount` to `WorkflowRunResult`. Treat a script as valid if it called a direct `agent()` or executed/loaded a loop. Update tool copy to describe `loop` as an available global only when implemented.

## Execution steps

1. Extend `WorkflowRunOptions` with `onLoopEvent` and optional `loopStoreRoot`.
2. Create `loop` using `createLoopRuntime()` inside `runWorkflow()` after `phase`, `log`, `budget`, and direct `agent` are defined.
3. Inject `loop` into `vm.createContext()`.
4. Track loop counts in runtime state.
5. Update `WorkflowRunResult` to include loop count/action count.
6. Update `workflow-tool.ts` to pass loop event callbacks and relax the direct-agent-count guard.
7. Update tool description/guidelines only enough to make `loop` discoverable without overwhelming the model.
8. Add tests that a script with `loop()` and zero direct `agent()` calls is accepted.

## Acceptance criteria

- Workflow scripts can call `loop(...)`.
- Existing scripts using only `agent`, `parallel`, and `pipeline` behave unchanged.
- Tool output does not reject valid loop-only workflows.
- Abort handling still aborts running loop subagents.

## Stop conditions

- Stop if loop-only workflows can complete without any durable action and accidentally bypass the tool’s useful-work guard; define explicit validity rules before continuing.
- Stop if `onLoopEvent` cannot be rendered or stored without disrupting current tool update behavior.

## Validation evidence

- [ ] Workflow integration tests passed.
- [ ] Tool guard tests passed.
- [ ] `npm test` passed or was deferred with reason.
- [ ] `jj status` inspected.

# Step 7 — Add loop-aware display, ambient types, exports, and docs

## Description

Expose and document the script-facing loop API and make live progress understandable during loop execution and replay.

## Dependencies

Step 6.

## Inputs / files to read

- `src/display.ts:1-230` for current snapshot and renderer.
- `types/workflow.d.ts` for ambient global docs.
- `src/index.ts` for public exports.
- `README.md` for usage, limitations, and examples.
- `src/workflow-tool.ts:14-71` for tool schema descriptions and prompt guidance.

## Outputs / files to change

- `src/display.ts` — loop action snapshot types and rendering.
- `types/workflow.d.ts` — `loop`, `LoopSpec`, `LoopAction`, `LoopEvent`, `LoopPolicy`, `AgentToolMode` ambient declarations.
- `src/index.ts` — export loop types/helpers.
- `README.md` — durable loop MVP docs, storage layout, example, limitations.
- `src/workflow-tool.ts` — updated tool schema/guidelines mentioning `loop`.
- `tests/workflow-display.test.ts`, `tests/workflow-tool.test.ts` — display and prompt coverage.

## Decision context

A durable loop must not silently skip cached actions. Users need to see when actions run, complete, fail, block, or are reused from cache. Editor IntelliSense and README examples must teach the fixed state schema plus reducer/router model.

## Recommendation

Extend the existing workflow snapshot rather than replace it. Add loop-specific rows below phases or as separate grouped output:

```text
◆ Workflow: implementation_plan_loop (loop active)
  ◆ Loop: implementation-plan (rev 4)
    ✓ extract-plan cached
    ● implement-objectives running
```

Keep rendering compact and avoid dumping full state.

## Execution steps

1. Add loop snapshot/action status types such as `running`, `done`, `cached`, `error`, `blocked`, and `unknown`.
2. Add `onLoopEvent` handling in `workflow-tool.ts` to update display snapshots.
3. Render cached action reuse explicitly.
4. Update `types/workflow.d.ts` with ambient API docs and an example type shape.
5. Update `README.md` with:
   - `meta.durable.loop.stateSchema` requirement;
   - `loop(spec)` contract;
   - action types;
   - tool modes;
   - `.pdw/loops` storage layout;
   - resume behavior;
   - write-action caveats;
   - MVP non-goals.
6. Add display tests for loop rows and cached/blocked statuses.
7. Add prompt/tool tests ensuring guidance names `loop` correctly.

## Acceptance criteria

- Loop progress appears in streamed tool updates.
- Cached actions are visible as cached/reused, not silent.
- Ambient types make reusable `.workflow.js`/TS-aware files understandable.
- README includes a complete implementation-plan-loop example.
- Public exports include loop types needed by library consumers.

## Stop conditions

- Stop if display changes make existing agent-only snapshots noisy or regress current tests.
- Stop if README examples imply unimplemented features such as gates, parallel loop actions, or worktree isolation.

## Validation evidence

- [ ] Display tests passed.
- [ ] Tool prompt tests passed.
- [ ] README reviewed for MVP scope accuracy.
- [ ] `npm test` passed or was deferred with reason.
- [ ] `jj status` inspected.

## Phase 4 — E2E and acceptance

# Step 8 — Add end-to-end fixtures and acceptance coverage

## Description

Prove the complete MVP with test fixtures that exercise state schema validation, first-run execution, persisted resume, cached action reuse, failed/blocking behavior, tool modes, and write-action safety. Close documentation and validation gaps.

## Dependencies

Steps 1-7.

## Inputs / files to read

- All files changed in Steps 1-7.
- `tests/workflow-runtime.test.ts`, `tests/workflow-tool.test.ts`, `tests/workflow-display.test.ts` for test style.
- `.github/workflows/ci.yml` to ensure final validation matches CI.

## Outputs / files to change

- `tests/loop-runtime.test.ts` and/or fixture files.
- `tests/loop-store.test.ts`, `tests/loop-schema.test.ts`, `tests/loop-tool-modes.test.ts` as needed.
- `README.md` final pass.
- Optional `docs/progress.md` only if project progress tracking is being introduced or updated.

## Decision context

The MVP is only credible if replay works under tests. Since write actions are dangerous to retry after interruption, tests must verify that incomplete write actions block continuation rather than rerun.

## Recommendation

Build tests around fake agents wherever possible for determinism. Use temporary directories for `.pdw` output. Include one integration-style test that runs a small loop twice and verifies the second run resumes from persisted state and does not call the fake agent for a cached action.

## Execution steps

1. Add a simple loop fixture with fixed state schema, extract action, reducer, and complete action.
2. Test first run creates manifest, events, state, action, and result files.
3. Test rerun uses persisted state and returns completion without re-executing completed action.
4. Test changed action with same key produces a conflict.
5. Test invalid reducer state fails validation.
6. Test incomplete write action blocks automatic retry.
7. Test read mode does not expose write/edit/bash tools.
8. Test abort behavior for a running loop agent action if feasible with fake agent hooks.
9. Run `npm test`.
10. Inspect `jj status` and summarize changed files.

## Acceptance criteria

- All existing tests pass.
- New loop tests cover the MVP behavior, not just happy paths.
- `.pdw/` runtime output is not accidentally committed from tests.
- Documentation examples correspond to tested behavior.
- Final validation command `npm test` passes.

## Stop conditions

- Stop if tests reveal nondeterministic file ordering or unstable hashes.
- Stop if loop tests require real model calls; replace with fake agents before continuing.
- Stop if write-mode safety cannot be tested deterministically.

## Validation evidence

- [ ] `npm test` passed.
- [ ] Important test output summarized.
- [ ] `jj status` inspected.
- [ ] Changed files reviewed for scope creep.
- [ ] Skipped tests or deferred checks documented.

## Ralph workflow metadata

### Suggested workflow config

- `mode: research-plan-execute`
- Approval policy: require plan approval before implementation; require explicit user approval before any future expansion beyond the MVP, especially gates, SQLite, worktree isolation, or Ralph adapters.
- Fresh-session expectation: each objective should be executed in a fresh Pi session or fresh Ralph packet with only the listed Order-1 context inlined.
- Max iteration guidance: one objective per execution packet where possible; checkpoint after each completed step; stop after any failing validation.
- Checkpoint guidance: inspect `jj status` after every objective and before any handoff.

### Objective/context seed

| Objective ID | Order-1 files/ranges | Order-2 files | Validation | Stop conditions |
| --- | --- | --- | --- | --- |
| step-1-loop-contracts | `src/workflow.ts:7-18`, `src/workflow.ts:228-360`, `tests/workflow-parser.test.ts`, `types/workflow.d.ts` | `README.md`, `src/index.ts` | `npm run test:unit -- tests/workflow-parser.test.ts`; `npm test` if parser shared behavior changes | Stop if state schema cannot fit literal metadata restrictions or metadata validation needs unresolved validator decisions. |
| step-2-schema-hash-utils | `package.json`, `tsconfig.json`, `biome.json`, `src/structured-output.ts` | `tests/workflow-runtime.test.ts`, `package-lock.json` | Utility tests; `npm test` | Stop if JSON Schema validator dependency causes module or lockfile conflicts. |
| step-3-loop-store | `src/workflow.ts:63-225`, `.gitignore`, `tests/workflow-runtime.test.ts` | `src/index.ts`, `README.md` | Store tests; `npm test` | Stop if `.pdw/` tracking policy or atomic file-write strategy is unclear. |
| step-4-tool-modes | `src/agent.ts:14-68`, `src/structured-output.ts`, `package.json` | Pi extension docs for tool APIs, `src/workflow.ts:101-137` | Tool-mode tests; existing workflow runtime tests; `npm test` | Stop if read mode cannot replace full coding tools or verify mode would misleadingly expose mutation tools. |
| step-5-loop-runtime | `src/workflow.ts:78-137`, `src/agent.ts:49-94`, new store/types/schema files | `tests/workflow-runtime.test.ts`, `README.md` | Loop runtime tests; `npm test` | Stop if callback invocation, action caching, or write-action safety semantics are ambiguous. |
| step-6-workflow-integration | `src/workflow.ts:63-225`, `src/workflow-tool.ts:76-176`, `tests/workflow-tool.test.ts` | `src/display.ts`, `types/workflow.d.ts` | Workflow integration tests; tool tests; `npm test` | Stop if loop-only workflows cannot be distinguished from no-op workflows safely. |
| step-7-loop-display-docs | `src/display.ts:1-230`, `types/workflow.d.ts`, `src/index.ts`, `README.md`, `src/workflow-tool.ts:14-71` | `tests/workflow-display.test.ts`, `tests/workflow-tool.test.ts` | Display tests; tool prompt tests; `npm test` | Stop if docs or UI imply unimplemented gates/parallel loop actions/worktree isolation. |
| step-8-e2e-acceptance | All changed source and tests | `.github/workflows/ci.yml`, `README.md` | `npm test` | Stop if any test requires live model calls, leaves `.pdw` artifacts in the repo, or write safety cannot be verified. |

## Suggested implementation order summary

1. Lock the public contract first: durable metadata in `meta`, fixed state schema, `loop` spec, action/event/policy types.
2. Add deterministic schema/hash/key utilities.
3. Build the file-backed store in isolation.
4. Make subagent tool profiles enforceable.
5. Implement the loop runtime with fake-agent tests before VM integration.
6. Inject `loop` into `runWorkflow` and update workflow tool behavior.
7. Add loop display, ambient types, exports, and README examples.
8. Add end-to-end replay/resume/write-safety acceptance tests and run `npm test`.

## Agent prompt for phased execution

Use this prompt to execute the plan in fresh sessions:

```text
You are implementing `agent/extensions/pi-dynamic-workflows/docs/plans/durable-loop-mvp.md`.

Work on the next incomplete step only. Read the step plus its dependencies and listed files. Do not implement later steps unless explicitly required by the current step's acceptance criteria.

Before editing, inspect the relevant files. After editing, run the step's validation, inspect `jj status`, and report:
- completed objective ID(s),
- changed files,
- validation commands and results,
- risks or stop conditions,
- whether docs/progress.md needed an update.

Do not commit. Stop immediately if validation fails, if the scope expands beyond the step, or if an architectural decision in the plan becomes invalid.
```

## Non-goals

- Approval gates or gate-resolution commands.
- Parallel loop action execution.
- Worktree isolation or safe parallel write agents.
- SQLite or database-backed storage.
- State migrations across schema versions.
- Ralph-specific objective/packet/evidence canonical documents.
- Hard sandboxing for untrusted workflow scripts.
- Exactly-once write side effects.
- A `/workflows` manager UI.
- Editing or checking in generated `dist/` output as part of routine source work.

## Risks and gates

| Risk | Gate / mitigation | Owner | Status |
| --- | --- | --- | --- |
| State schema validation is too permissive or too strict | Add focused schema tests; require `additionalProperties: false` examples in docs | Implementing agent | Open |
| Action hash invalidation surprises users | Document action key/hash behavior; fail loudly on conflicts instead of silently reusing | Implementing agent | Open |
| `verify` mode falsely implies non-mutating shell safety | Document limitation; if bash-only composition is unclear, defer verify or make it read-only | Implementing agent | Open |
| Incomplete write action reruns against dirty workspace | Persist started write actions and block automatic retry after interruption | Implementing agent | Open |
| Loop display makes existing workflows noisy | Preserve existing agent-only rendering and add loop rows only when loop events exist | Implementing agent | Open |
| File-backed store has partial-write or path traversal bugs | Use safe keys, atomic writes, temp dirs in tests, and store abstraction | Implementing agent | Open |
| Scope creep into gates/Ralph/worktrees | Enforce Non-goals; defer to later design docs | Maintainer | Open |

## Acceptance matrix

| Requirement | Evidence | Status |
| --- | --- | --- |
| `meta.durable.loop.stateSchema` is parsed and validated before script execution | Parser tests and metadata validation code | Pending |
| `loop(...)` is injected as a workflow global | Runtime integration test with loop-only script | Pending |
| Loop state validates on initial load and every reducer output | Schema/runtime tests with invalid reducer state | Pending |
| Loop state persists under `.pdw/loops/<key>/` | Store tests verifying manifest/events/state/actions/results | Pending |
| Rerunning the same script resumes from persisted state | Runtime test that second run skips completed action | Pending |
| Completed action reuse is explicit and action conflicts fail | Store/runtime tests for cached action and changed action hash | Pending |
| Agent action kinds are user-defined strings | Type/API docs and tests using arbitrary `kind` values | Pending |
| Read mode excludes mutation tools | Tool-mode test proving no `bash`, `edit`, or `write` in read mode | Pending |
| Structured output still works for loop agent actions | Runtime test with action schema and captured result | Pending |
| Incomplete write action blocks retry | Store/runtime test for started write action without completion | Pending |
| Existing `agent`, `parallel`, and `pipeline` behavior remains compatible | Existing workflow tests still pass | Pending |
| Progress UI shows loop actions and cached reuse | Display tests and rendered example | Pending |
| Ambient workflow types include `loop` | `types/workflow.d.ts` update and build success | Pending |
| README documents API, storage, resume, modes, and limitations | README review against implemented behavior | Pending |
| Final validation passes | `npm test` output | Pending |
