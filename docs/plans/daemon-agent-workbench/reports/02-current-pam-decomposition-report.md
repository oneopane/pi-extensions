# Current PAM decomposition report

## Executive summary

`packages/pam` is already partly organized as a headless durable orchestration runtime, but the boundaries are not the future daemon/workbench boundaries. The strongest reusable assets are the typed SDK definitions, flow algebra, durable execution/event model, registry records, policy compilation, object projections, and much of the storage/repository layer. The weakest extraction candidates are the current Pi SDK dispatch path, background executor/daemon layer, and Pi TUI command/view registration; these should be treated as transitional implementations rather than foundations for the global session daemon.

The future split should make PAM a daemon-side service/plugin over daemon-owned sessions. The Pi extension should become only a session adapter: it exposes LLM-visible tool schemas, per-session hooks such as `tool_call`, and `pam_final_output`, then delegates every durable mutation and orchestration decision to the daemon service.

A critical design correction: the current `packages/pam/src/core/executor/*` daemon is not the proposed global `pi-session-daemon`. It is a narrow background-executor façade over detached runners plus store files. It does not own live `AgentSessionRuntime` instances, does not provide live attach/observe/control semantics, and does not solve controller leases, workspace isolation, curated extension bundles, or frontend reconnect.

## 1. Proposed package/module split

### `pam-core`

Purpose: headless domain, schemas, algebra, durable event language, projection primitives, and pure/mostly-pure helpers. It should not import `@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`, or register tools/commands.

Move here:

- typed definition SDK: `src/sdk/**`, `src/sdk.ts` public barrel where feasible
- flow API types and most flow algebra from `src/flow.ts`, after replacing direct store/service construction with injected service interfaces
- durable execution kernel: `src/kernel/**`
- standard durable behaviors: `src/std/**`
- program definition/types/IR execution primitives where they are runtime-agnostic: `src/programs/define.ts`, `types.ts`, standard program descriptors, `src/kernel/flow-ir/**`
- object refs/actions/projection types: `src/core/objects/**`
- core type definitions: `src/core/types/**`, `src/types.ts`
- policy schema/compiler helpers: `src/core/policy/compiler.ts`, `src/sdk/policy.ts`
- structured output/ref utilities where not Pi-dispatch-specific: `src/structuredOutput.ts`, `src/structuredRefs.ts`

### `pam-service`

Purpose: daemon-side orchestration service. Owns durable PAM state and coordinates daemon-owned Pi sessions through a daemon session API. It is the only layer that should mutate agents/runs/tasks/invocations/policies/manifests/relations/attention items.

Move or rebuild here:

- store backends and repos: `src/store.ts`, `src/core/storage/**`
- services: `src/services/**`, after removing Pi command/UI assumptions
- registry loading/governance: `src/core/registry/**`, `src/registry.ts`, `src/services/registry.ts`, `src/services/agentEvolution.ts`
- runtime orchestration: `src/core/runtime/invocationRunner.ts`, `compositeExecutor.ts`, `manifest.ts`, `backgroundReconciler.ts`, but replace `sdkDispatch`/detached execution with daemon session calls
- policy enforcement record/audit service: `src/policy.ts`, `src/core/policy/runtimeGate.ts`, `src/services/policyTrace.ts`
- workflow compiler/preview/runner service pieces: `src/workflows/**`, with trusted execution isolated from session adapters
- doctor modules as service diagnostics: `src/doctor/**`
- compact facades as daemon API handlers, not LLM tool implementations: `src/facade/*Facade.ts`

### `pam-session-adapter`

Purpose: thin per-session Pi extension. It registers LLM-visible tools and session hooks, but stores no durable orchestration state except transient request correlation.

Move/rewrite here:

- extension entrypoint: `index.ts`, reduced to resource/tool/hook registration
- tool schema registration: current schemas from `src/registerSupport.ts`, `src/facade/schemas.ts`
- compact tool registration: rewrite `src/facade/registerFacadeTools.ts` to call daemon HTTP/WebSocket API
- legacy granular tool registration, if kept: rewrite `src/registerCoreTools.ts`, `src/registerOpsTools.ts` to call daemon API
- session-side hooks:
  - `tool_call` policy hook: evaluate/block only by asking `pam-service`; must remain session-side because Pi tool blocking happens in the session event pipeline
  - `pam_final_output` dynamic tool registration/capture for typed invocations
  - optional resource discovery for PAM skill/prompt guidance
- session context extraction: current `serviceContextForPi()` should become a small adapter that sends current session id/path/lease/profile to daemon, not a store selector

### `pam-ui` / frontend views

Purpose: human views over daemon/service projections.

Split into two tracks:

1. **Legacy Pi TUI adapter UI**, nearly free compatibility:
   - existing `/pam` commands and custom renderers can remain as a curated Pi extension view, but must call daemon APIs.
   - current files under `src/ui/**` are useful as a prototype for projection rendering and command vocabulary.
2. **Workbench frontend views**:
   - daemon/WebSocket client views for session list, runs/jobs, attention queue, manifests, topology/timeline/lineage, and mode/profile indicators.
   - should not depend on Pi `ctx.ui.custom()` or `@earendil-works/pi-tui` components.

### Legacy compatibility

Keep only if low-cost:

- preserve compact tool names: `pam_run`, `pam_jobs`, `pam_flow`, `pam_registry_compact`, `pam_doctor`, `pam_artifacts`
- preserve granular names in a compatibility bundle/profile, not the default
- preserve `/pam ...` command vocabulary as a frontend/adapter alias layer
- do not preserve current in-process store mutation semantics

## 2. File/module mapping table

| Current module(s) | Proposed location | Action | Notes |
|---|---:|---|---|
| `src/sdk/**`, `src/sdk.ts` | `pam-core` | Move mostly as-is | Good headless contract for trusted definitions. |
| `src/core/types/**`, `src/types.ts` | `pam-core` | Move/refine | Separate service-only fields from public protocol types. |
| `src/core/objects/**` | `pam-core` | Move | Reusable object ref/action/projection model. |
| `src/kernel/**` | `pam-core` | Move mostly as-is | Durable event model is valuable; keep storage adapters separate. |
| `src/std/**` | `pam-core` | Move | Durable standard behaviors are service-agnostic if flow runtime is injected. |
| `src/flow.ts` | `pam-core` + `pam-service` | Split | Public algebra in core; `InvocationRunner`, `spawnAgentService`, `sendMessageService`, `MeshStore` wiring moves behind service interfaces. |
| `src/core/policy/compiler.ts`, `src/executionPolicy.ts` | `pam-core`/`pam-service` | Split | Compile/render in core; resolution against store in service. |
| `src/core/policy/runtimeGate.ts`, `src/policy.ts` | `pam-service` + adapter hook | Split | Blocking must occur session-side; durable evaluation/audit belongs service-side. |
| `src/core/registry/**`, `src/registry.ts` | `pam-service` | Move with caution | Executes trusted TS; should run in daemon-side trusted worker/process, not LLM session. |
| `src/core/storage/**`, `src/store.ts` | `pam-service` | Move/rework | Store is service implementation, not core. SQLite snapshot compatibility needs cleanup. |
| `src/core/runtime/manifest.ts` | `pam-service` | Move | Strong service asset; add daemon session/profile/bundle fields. |
| `src/core/runtime/invocationRunner.ts` | `pam-service` | Rewrite around daemon sessions | It currently creates tasks/manifests and calls local SDK dispatch. Keep orchestration shape, replace execution backend. |
| `src/core/runtime/compositeExecutor.ts` | `pam-service` | Move | Composite execution belongs daemon-side. |
| `src/core/runtime/modelExecutor.ts`, `sdkSessionWorkerBackend.ts` | `pam-service` transitional | Rewrite/delete | These couple PAM to creating/disposing Pi SDK sessions directly. Future service should call daemon-owned runtimes. |
| `src/sdkDispatch.ts` | Delete/rewrite | Rewrite | Current path creates a private `createAgentSession`, captures events, then disposes. This is the opposite of live daemon ownership. |
| `src/core/runtime/backgroundInvocationRunner.ts` | Delete/rewrite | Rewrite | Detached child process runner is not live attach; may remain only as fallback worker implementation. |
| `src/core/runtime/backgroundReconciler.ts` | `pam-service` | Move/rework | Useful recovery ideas, but reconcile against daemon job/session state, not pid files only. |
| `src/core/executor/daemon*.ts`, `queueOwner.ts`, `activeSessionRegistry.ts` | New global daemon/PAM service | Rewrite | Current daemon protocol is too narrow and store-local. Do not extract as target daemon. |
| `src/services/**` | `pam-service` | Move/refactor | Mostly good service surface; remove direct Pi UI/session assumptions and expose HTTP/WS handlers. |
| `src/facade/*Facade.ts` | `pam-service` | Move | Good compact API implementation. |
| `src/facade/registerFacadeTools.ts` | `pam-session-adapter` | Rewrite | Register schemas; execute via daemon API. |
| `src/registerCoreTools.ts`, `src/registerOpsTools.ts` | `pam-session-adapter` legacy | Rewrite/thin | Keep only as compatibility profile. |
| `src/registerUi.ts` | `pam-ui` legacy adapter | Rewrite/thin | Command parsing can remain; service calls go over daemon. |
| `src/ui/**` | `pam-ui` | Split/reuse selectively | Projection renderers are reusable conceptually; Pi component modals are legacy-only. |
| `src/doctor/**` | `pam-service` | Move | Diagnostics should query daemon/session/workspace state. |
| `src/workflows/**` | `pam-service` | Move with sandboxing | Natural compiler and TS runner are daemon-side; trusted code execution requires isolation policy. |
| `src/programs/**` | `pam-core` + `pam-service` | Split | Definitions/types in core; registry/runner in service. |
| `src/integrations/improvementKit.ts` | service/adapter bridge | Re-evaluate | Improvement Kit remains generic; PAM should only integrate via generic API. |
| `src/session-search.ts`, `src/sessionParser.ts`, `src/piJsonEvents.ts` | service or shared | Move/rework | In global daemon, session indexing should likely be shared/global, not PAM-owned. |
| `src/cli.ts`, `selftest*`, `realSdkEventSmoke.ts` | legacy/testing | Delete/rewrite | Replace with daemon/service tests. |

## 3. Risks from current storage/runtime coupling

1. **`MeshStore` is both service database and runtime object graph.** Repos mutate a full `MeshState` snapshot and also append events. This creates dual sources of truth: state snapshots, JSONL events, SQLite projection tables, manifest files, replay input files, prompt snapshots, and Pi JSONL entries.

2. **SQLite is not yet a clean normalized store.** `SqliteMeshStoreBackend` still uses `state_snapshots` as the source for `loadState()` and syncs projection tables. This is useful for migration, but it is not a daemon-grade concurrent object store yet.

3. **File side effects are outside transactions.** `InvocationRunner.prepareInvocation()` creates state records, writes invocation JSON, writes prompt snapshots, writes replay inputs, and writes manifest files. If any side effect fails mid-flight, recovery is ad hoc.

4. **Runtime execution is embedded in persistence services.** `InvocationRunner` both creates durable records and executes a Pi SDK session. In the target architecture, record creation and session execution must be separate service operations coordinated with daemon-owned sessions.

5. **Background execution serializes too much runtime state.** Detached runner configs embed `PreparedInvocation`. This works for process fallback but is brittle for live sessions, bundle/profile changes, and upgrades.

6. **Branch semantics leak through `AsyncLocalStorage`.** `serviceContextForPi()` can swap the execution log to `PiSessionExecutionLog` and branch mode to active branch. That is clever for current Pi extension UX, but daemon services need explicit session/workspace parameters, not ambient process-local state.

7. **Singleton store is only in-process hygiene.** `getPamStore()` prevents duplicate in-process stores, but global daemon operation needs database-level concurrency, leases, transaction boundaries, and workspace/project partitioning.

## 4. How PAM tools become thin daemon-backed session adapters

Current tools should be treated as schemas plus UX names. Their execution bodies should move behind daemon endpoints.

| Current tool surface | Future adapter behavior | Daemon service call |
|---|---|---|
| `pam_run` | Validate args, attach current session/profile/capability context, POST request | `POST /v1/pam/runs` or `/v1/pam/invocations` |
| `pam_jobs` | List/status/await/interrupt/resume by id | `GET/POST /v1/pam/jobs/*` |
| `pam_flow` | Submit preview/run/draft request; stream progress | `/v1/pam/flows/*` |
| `pam_registry_compact` | Registry reload/list/show/validate | `/v1/pam/registry/*` |
| `pam_doctor` | Read-only diagnostics | `/v1/pam/doctor` |
| `pam_artifacts` | Bounded refs/audit/schema/session evidence | `/v1/pam/artifacts/*` |
| granular `pam_*` tools | Compatibility profile only | Same service APIs, narrower request shapes |

Session-side code that should remain local:

- tool registration and schema exposure to the LLM
- `tool_call` hook that can synchronously block a Pi tool call after daemon policy evaluation
- dynamic `pam_final_output` tool exposure/capture for typed agent invocations
- attaching current session id/path, active controller lease id, mode (`prompt`/`steer`/`follow-up`/`abort-takeover`), capability profile, and bundle version to daemon requests
- bounded fallback messages when daemon is unavailable

Everything else—runs, tasks, invocations, manifests, background jobs, registry drafts/approval, flow execution, replay, audits, attention, policy traces—belongs in `pam-service`.

## 5. Where flow execution should live

Flow execution should live in `pam-service`, not in the session adapter and not in the frontend.

Reasons:

- flows create durable ProgramRun/NodeRun/invocation/session-binding records;
- flows may spawn multiple daemon-owned Pi runtimes;
- cancellation/pause/checkpoint/replay must outlive one frontend or one LLM session;
- composite agents must remain first-class typed PAM agents with manifests and policy snapshots;
- flow execution needs centralized policy, budget, and capability enforcement.

`pam-core` should keep the flow algebra and public types. `pam-service` should provide the concrete executor that binds flow primitives to daemon session APIs. Trusted TypeScript workflows/composites should execute in daemon-side workers with explicit trust/sandbox policy, because registry loading currently executes local TS.

## 6. Current daemon code and why it is insufficient for live attach

Current daemon/executor modules:

- `src/core/executor/daemonProtocol.ts`
- `daemonServer.ts`
- `daemonClient.ts`
- `daemonProcess.ts`
- `daemonRecovery.ts`
- `activeSessionRegistry.ts`
- `queueOwner.ts`
- `src/services/dispatch.ts`

They provide a transitional background executor with HTTP methods: `submit`, `status`, `await`, `interrupt`, `resume`. This is not the proposed global session daemon.

Missing or wrong for live attach:

- no ownership of all live `AgentSessionRuntime` instances;
- no main-user-chat runtime ownership;
- no session event WebSocket stream for frontends;
- no controller/observer lease model;
- no workspace/project/session-link registry beyond PAM store-local files;
- no curated extension bundle/profile model;
- no capability negotiation for session adapters;
- no live prompt/steer/follow-up routing to an already-running `AgentSession`;
- `liveResume()` still creates a new `InvocationRunner` against a stored session path rather than steering an existing live worker;
- soft interrupt mostly records intent unless a narrow active claim exists;
- active-session claims are JSON files, not runtime handles;
- detached fallback spawns a process that creates/disposes a private Pi session, making observation/attach secondary and lossy.

Recommendation: rewrite this layer as part of the global `pi-session-daemon`. Reuse names and lessons, not code shape.

## 7. Capability/bundle implications for PAM sessions

PAM needs explicit capability profiles because a typed/composite PAM invocation may require a different tool surface than the parent chat.

Suggested profile axes:

- PAM tool surface: `none`, `compact`, `full`, `legacy-both`
- final output: dynamic `pam_final_output` enabled with invocation-specific schema or disabled
- built-in Pi tools: none/read-only/repo-edit/full-local
- session hooks: policy gate hook enabled/disabled, telemetry hook enabled/disabled
- UI bridge: whether adapter can broker user confirmations through daemon/frontend
- artifact/session evidence tools: bounded read/search only vs full artifacts
- extension bundle id/version: curated set of session adapters/resources

Hot-swap guidance:

- Safe hot-swap: prompt guidance/resources, inactive compact/granular tool advertisement, UI render preferences.
- Requires session rebind/reload: changing active extension bundle, adding/removing session hooks, changing available LLM tools in a live session, changing `pam_final_output` schema.
- Requires replacement session: changing trust boundary, cwd/workspace root, filesystem policy roots, model provider auth context, or switching from legacy local-PAM store to daemon-owned PAM service.

Important caveat: `pam_final_output` is invocation-specific. If the daemon wants one live session to run multiple typed invocations with different output schemas, the adapter must either rebind tools per invocation or expose a generic final-output tool with service-side schema validation. Both choices affect bundle mutation semantics.

## 8. Wrong or incomplete assumptions in the proposed architecture

1. **“Thin session adapters” are necessary but not sufficient.** Some behavior must stay inside the session event/tool pipeline: policy blocking, final-output capture, active tool surface, and UI confirmation hooks.

2. **Curated bundles are still hard.** Even without arbitrary third-party compatibility, bundle/profile mutation must define exactly when Pi sessions reload or get replaced.

3. **Trusted local TypeScript is a daemon security problem.** Current registry loading imports arbitrary TS in-process. A global daemon must isolate or explicitly trust these modules, because a bad agent definition can poison the whole workbench.

4. **Current PAM storage cannot simply become daemon metadata.** It mixes snapshot state, append-only events, projection tables, and sidecar files. The daemon needs a clearer storage contract and transactional boundaries.

5. **Live attach requires Pi runtime ownership, not session paths.** Storing `sessionPath`/`sessionId` is useful metadata but not a control plane. The daemon must hold runtime handles or worker channels.

6. **Backward compatibility being a non-goal should be enforced.** If compatibility code remains default, the architecture will drift back toward in-process Pi extension behavior. Legacy tools should be opt-in profiles.

7. **OpenTUI frontend is not PAM UI.** The workbench should render daemon/session/PAM projections. Existing `src/ui/**` can inspire views, but Pi TUI components should not shape the frontend API.

## 9. Recommended migration path

1. **Freeze a daemon-facing PAM service contract.** Define request/response/event schemas for runs, jobs, registry, flows, artifacts, doctor, projections, policy, and final-output capture.

2. **Extract `pam-core`.** Move types, SDK definitions, kernel events, projections types, policies, and standard behavior primitives behind no-Pi imports.

3. **Refactor current services in-place.** Make `src/services/**` callable without `ExtensionContext`; remove ambient Pi session assumptions from service APIs.

4. **Build `pam-service` over the existing store as a compatibility implementation.** Initially it may still call existing `InvocationRunner`, but expose the future daemon API shape.

5. **Rewrite compact tools as daemon-backed adapters.** Keep current tool names; replace direct service/store calls with local daemon calls. Keep granular tools behind a legacy profile.

6. **Replace `sdkDispatch` with daemon session execution.** This is the major cutover: PAM service requests daemon-owned sessions instead of creating private SDK sessions.

7. **Move flow/composite execution fully daemon-side.** The session adapter should only start/observe/control flows.

8. **Add workbench views over projections.** Reuse object projection concepts, not Pi TUI component implementations.

9. **Retire transitional executor daemon.** Once global daemon owns sessions and jobs, delete or demote `core/executor/*` and detached background runner paths to emergency fallback.

## 10. Rewrite rather than extract

Rewrite these rather than extracting mechanically:

- `src/sdkDispatch.ts`
- `src/core/runtime/modelExecutor.ts`
- `src/core/runtime/sdkSessionWorkerBackend.ts`
- `src/core/runtime/backgroundInvocationRunner.ts`
- `src/core/executor/daemonServer.ts` / `daemonClient.ts` / `daemonProtocol.ts`
- `src/core/executor/activeSessionRegistry.ts`
- `src/core/executor/queueOwner.ts`
- `src/registerCoreTools.ts`, `src/registerOpsTools.ts`, `src/facade/registerFacadeTools.ts` execution bodies
- `src/registerUi.ts` service coupling and all Pi TUI modal assumptions for the workbench

Extract these first:

- `src/sdk/**`
- `src/core/types/**`
- `src/kernel/**`
- `src/std/**`
- `src/core/objects/**`
- policy compiler and builtin policies
- service projection/action concepts
- manifest/replay snapshot data model

