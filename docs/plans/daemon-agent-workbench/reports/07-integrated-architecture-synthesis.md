# 07 — Integrated architecture synthesis

## Executive summary

The superseding direction should be a **global Pi session daemon plus OpenTUI/Solid agent workbench**, not an in-process OpenTUI Pi frontend. The old `docs/plans/opentui-pi-frontend/` RFC is valuable historical research, but its core premise is now obsolete: the frontend must not own one `AgentSessionRuntime` or directly bind extension UI. The daemon should own all live Pi runtimes, expose a local HTTP/WebSocket product API, broker structured extension UI requests, enforce controller/observer leases, persist sidecar metadata/links, and host PAM/Prompt Workbench services.

Recommended v0 is deliberately narrow:

- daemon auto-start/connect with local auth;
- at least two daemon-owned live Pi runtimes;
- OpenTUI/Solid workbench session list, attached transcript, composer, jobs/PAM panel, attention queue, lease/mode/profile indicators;
- explicit input modes: `prompt`, `steer`, `follow-up`, `abort-takeover`;
- one controller lease per runtime, many observers;
- daemon metadata and graph links persisted separately from Pi JSONL;
- frontend restart/reconnect without losing daemon-owned live runtime state.

Do not attempt arbitrary Pi extension UI compatibility in v0. Support curated bundles and structured daemon-brokered UI (`notify`, status, confirm/select/input/editor, attention items). Unsupported Pi TUI component factories should fail visibly or become explicit compatibility-profile work, not hidden product scope.

The storage/graph report confirms the storage stance: v0 should keep Pi JSONL as transcript canonical, while daemon SQLite is canonical for daemon-owned identity, lifecycle, links, leases, workspaces/projects, service objects, projections, and typed graph nodes/edges.

---

## 1. Final architecture summary

### Target shape

```text
global pi-session-daemon
  owns live AgentSessionRuntime objects
  owns workspace/project/runtime/session metadata
  persists sidecar links, projections, leases, attention, jobs
  exposes local HTTP + WebSocket API
  binds daemon-side extension UI brokers to sessions
  hosts PAM service and Prompt Workbench service

PAM service/plugin
  daemon-side durable orchestration
  owns agents/runs/tasks/invocations/policies/manifests/flows/projections
  creates/controls daemon-owned Pi runtimes through daemon APIs

Prompt Workbench service
  daemon-side prompt preparation/artifact/job service
  owns preparations, generation jobs, artifacts, exports, graph links
  never submits generated prompts; insertion is explicit controller action

session adapters / curated bundles
  thin Pi extensions loaded in daemon-owned sessions
  register LLM-visible daemon-backed tools (e.g. pam_run, pam_jobs, pam_final_output)
  hold no durable orchestration or artifact state

OpenTUI/Solid workbench
  reconnectable daemon client
  renders daemon projections, live transcript, jobs/PAM, attention queue
  acquires/relinquishes controller leases
  sends explicit input-intent commands
```

### Identity model

Use explicit IDs to avoid runtime/session confusion:

- `daemonId`: current daemon process identity.
- `workspaceId`: user work area; usually a repo/task context with daemon metadata root.
- `projectId`: normalized project identity independent of a path alias.
- `runtimeId`: daemon-owned live `AgentSessionRuntime` handle. Stable across `newSession`, `switchSession`, and `fork` unless closed/recreated.
- `runtimeGeneration`: increments every time `runtime.session` is replaced.
- `sessionId`: Pi JSONL session header id; changes across new/fork/switch.
- `sessionFile`: canonical Pi transcript file path when persisted.
- `clientId`, `connectionId`, `leaseId`, `leaseGeneration`: frontend/control fencing identities.

### Runtime lifecycle

The daemon should maintain a `RuntimeRegistry`:

```text
runtimeId -> RuntimeRecord
  runtime: AgentSessionRuntime
  generation
  workspaceId/projectId/cwd/agentDir
  current sessionId/sessionFile
  bundleProfileId/version
  controllerLease?
  observers
  extensionUiBroker
  event ring buffer
  sidecar metadata links
```

Lifecycle rules:

1. Create one `AgentSessionRuntime` per live runtime.
2. Bind a stable daemon `ExtensionUIContext` broker to the current `runtime.session`.
3. Subscribe to the current `AgentSession`; fan out normalized events.
4. On session replacement, use Pi runtime hooks to tear down old UI requests, increment generation, bind a fresh broker to the new session, resubscribe, and emit `runtime.session_replaced`.
5. Never rebind extensions just because a frontend attaches or acquires a lease; rebinding emits lifecycle events and is a session operation.

### Protocol model

Use HTTP for bootstrap/snapshots/mutations and WebSocket for live streams and UI requests:

- HTTP: `/v0/health`, daemon info, workspaces/projects, runtimes, snapshots/messages, input, abort, leases, attention, PAM, Prompt Workbench.
- WebSocket: `client.hello`, `runtime.attach`, lease heartbeat/change events, runtime events, extension UI request/response, PAM/job/attention events.
- Envelope: versioned JSON with `id`, `type`, `method/topic`, `runtimeId`, `workspaceId`, `payload`, `error`, timestamps, and monotonic per-domain sequence.

### Storage model

For v0:

- Pi JSONL remains canonical for transcript content, message entries, and Pi tree/branch semantics.
- Daemon SQLite is canonical for daemon-owned identity and lifecycle: workspaces, projects, runtimes, runtime generations, session-file registry, controller leases, observer attachments, attention, jobs, PAM state, Prompt Workbench artifacts, and service projections.
- Adopt a graph-shaped schema immediately: typed `graph_nodes`, `graph_edges`, and append-only `daemon_events`, even while SQLite is the backing store.
- Use explicit `workspaceId` and `projectId`; never infer durable project identity solely from cwd, git root, or remote URL.
- Treat path, git root, canonical remote, worktree family, and user markers as project aliases with confidence/provenance. Remote-only or worktree-family-only matches should create candidates/attention, not silent merges.
- Derived session indexes remain rebuildable from Pi JSONL where possible, following `shared/pi/session-index` conventions.
- Do not copy full transcript content into daemon tables by default. Add normalized transcript projections/FTS later only under explicit privacy/retention policy.
- Do not make Pi JSONL custom entries the source of truth for daemon services; at most write backlinks/breadcrumbs.

---

## 2. Decisions confirmed

1. **Global daemon first.** All live sessions, including the main user chat, are daemon-owned.
2. **Frontend as client/controller.** OpenTUI/Solid does not instantiate or own `AgentSessionRuntime`.
3. **Product category: agent workbench/OS.** This is not merely a better Pi TUI.
4. **Local HTTP + WebSocket product API.** Existing Pi RPC is inspiration only, not the daemon protocol.
5. **Controller/observer lease model.** One controller per runtime; many observers; mutating commands require fenced lease tokens.
6. **Curated bundles over arbitrary compatibility.** Arbitrary third-party Pi extension compatibility is a non-goal for v0.
7. **Structured extension UI brokering.** Daemon binds UI brokers; frontend answers structured requests/attention items.
8. **PAM daemon-side.** PAM durable orchestration moves to service/plugin over daemon-owned sessions; session tools become thin adapters.
9. **Prompt Workbench daemon-side.** Prompt artifacts/preparations/jobs become workspace resources; generated prompts are never submitted automatically.
10. **Pi JSONL retained for v0 transcripts.** Sidecar daemon metadata is separate and should anticipate graph-native migration.
11. **Graph-shaped SQLite store for v0.** SQLite should store typed daemon objects/events/nodes/edges from day one; it is not merely a string-label sidecar.
12. **Project identity is explicit.** `projectId` is primary; cwd, git root, remotes, and worktree family are aliases with provenance/confidence.
13. **Old OpenTUI RFC is historical.** Prefer a new superseding RFC rather than patching `opentui-pi-frontend`.

---

## 3. Decisions tentative

1. **Repository location.** A new repo is plausible and likely cleaner for prototype velocity; this repo remains reference material. If developed here, keep it as an experimental package and do not auto-load it as a Pi extension.
2. **Daemon store implementation details.** SQLite is the recommended v0 store, but exact library/runtime choice, schema migration tooling, and service-table ownership need confirmation.
3. **Daemon crash semantics.** Recommended honest v0: live runtimes are lost on daemon crash; persisted session files can reopen; leases invalidated. A more durable worker/process model is later work.
4. **OpenTUI/Solid component strategy.** Specialist report recommends OpenTUI Solid. Spikes are needed for textarea, overlays, event rate, and transcript scale.
5. **Extension UI surface.** v0 should support simple structured UI. Whether `editor` dialogs are in v0 or early v1 is open.
6. **PAM service cutover timing.** Existing PAM can initially expose a compatibility service shape, but `sdkDispatch`/background executor must eventually be replaced.
7. **Prompt generation engine.** Could use direct daemon model calls or scratch daemon-owned compiler sessions; either must be logged as jobs, not main chat turns.
8. **Project alias merge policy.** Need user decision on how aggressive auto-linking should be for canonical remote and worktree-family matches. Recommendation: exact path/git-root can auto-link; remote-only/worktree-family-only should propose candidates.

---

## 4. Deferred research items

1. **Bundle/profile mutation semantics** (explicitly deferred): what can hot-swap, what requires session reload/rebind, and what requires replacement session.
2. **Graph-native transcript migration details**: v0 sidecars Pi JSONL, but later phases need normalized transcript projections, dual-write validation against `SessionManager.buildSessionContext()`, and eventual graph-native canonical transcripts.
3. **OpenTUI/Solid code spikes**:
   - controlled textarea behavior;
   - transcript scale/virtualization;
   - collection reordering stability;
   - overlay focus trapping;
   - high-rate WebSocket text delta batching;
   - reconnect/replay UX;
   - keybinding portability;
   - terminal lifecycle cleanup.
4. **Pi SDK isolation risks**: provider/model registry globals, resource reload side effects, theme/keybinding globals, and extension trust boundaries.
5. **Daemon security model**: loopback token vs Unix domain socket, browser origin policy, token rotation, request body limits.
6. **PAM trusted TypeScript isolation**: registry/workflow loading currently executes local TS; daemon-wide impact needs sandbox/trust policy.
7. **Privacy/retention policy**: Prompt Workbench capture/artifacts, session-derived context, logs, attention records, and exports.
8. **Terminal baseline**: decide supported terminals and accessibility/reduced-motion requirements.

---

## 5. Invalidated assumptions from the old RFC

1. **Frontend-owned runtime is obsolete.** The daemon, not the OpenTUI frontend, owns `AgentSessionRuntime`.
2. **Frontend extension binding is obsolete.** `session.bindExtensions()` belongs in the daemon; frontends attach to daemon brokers.
3. **Full Pi TUI compatibility is not a v0 goal.** Arbitrary `ctx.ui.custom()`, custom editors, footer/header factories, and ANSI component wrapping are no longer central.
4. **ANSI-to-OpenTUI bridge is optional future compatibility.** Useful if curated bundles need it, but not required for daemon-client v0.
5. **RPC-vs-in-process frontend tradeoff is superseded.** The new boundary is daemon product API, not Pi RPC or in-process frontend.
6. **One active session is insufficient product model.** Workbench must show multiple live runtimes/sessions and PAM jobs.
7. **Native Pi UI parity is the wrong success criterion.** Success is lease-safe multi-session orchestration and reconnectable workbench control.
8. **Split-footer/alternate-screen is secondary.** The central question is daemon projections and Solid UI state, not native TUI shell mode.
9. **Prompt Workbench overlays should not be ported.** They should be rewritten as daemon-native workbench panels.
10. **PAM current daemon is not the target daemon.** Existing PAM executor daemon is a narrow background job mechanism, not a global session control plane.

---

## 6. Recommended new docs/RFC file structure

Create a new superseding RFC package, for example:

```text
docs/plans/daemon-agent-workbench/
  README.md
  00-executive-summary.md
  01-product-goals-and-non-goals.md
  02-system-architecture.md
  03-daemon-runtime-lifecycle.md
  04-daemon-protocol-http-ws.md
  05-storage-and-graph-model.md
  06-workspace-project-identity.md
  07-controller-observer-leases.md
  08-extension-ui-broker-and-attention.md
  09-capability-bundles-and-profiles.md
  10-pam-service-decomposition.md
  11-prompt-workbench-service-decomposition.md
  12-opentui-solid-workbench.md
  13-session-adapters-and-curated-bundles.md
  14-security-trust-and-privacy.md
  15-v0-implementation-plan.md
  16-testing-and-spikes.md
  17-risk-register.md
  18-open-questions.md
  decision-log.md
  evidence.md
```

Keep `docs/plans/opentui-pi-frontend/` unchanged as historical context and reference it from the new README as superseded.

---

## 7. Proposed v0 implementation phases

### Phase 0 — Protocol and fake daemon first

- Define typed protocol envelopes, snapshots, runtime summaries, transcript events, attention requests, leases, and input modes.
- Build a fake daemon client/server for UI tests.
- Decide repo/package location and runtime assumptions.

### Phase 1 — Daemon skeleton

- Auto-start/discovery metadata and token files.
- Loopback HTTP health/info.
- WebSocket `client.hello` and basic event stream.
- SQLite metadata store with schema versioning.

### Phase 2 — Runtime registry

- Create/open at least two daemon-owned `AgentSessionRuntime` objects.
- Track `runtimeId`, generation, current `sessionId/sessionFile`, cwd/workspace.
- Subscribe/fan out Pi session events.
- Implement snapshots and event sequence ring buffers.

### Phase 3 — Workbench UI vertical slice

- OpenTUI/Solid shell with session list, attached transcript, composer, right rail placeholder, footer.
- Attach to a runtime and render snapshot + live events.
- Reconnect to daemon and restore last attached runtime when possible.

### Phase 4 — Lease and explicit input control

- Controller lease acquire/renew/release with fencing.
- Enforce lease on `runtime.input`.
- Implement `prompt`, `steer`, `follow-up`, `abort-takeover` payloads and UI mode indicator.
- Reject stale or second controllers.

### Phase 5 — Extension UI broker and attention queue

- Bind daemon-side broker into sessions.
- Support `notify`, `setStatus`, `confirm`, `select`, `input`, `editor` if feasible.
- Add attention queue persistence and frontend right-rail/modal handling.
- Safe defaults for no attached controller: deny/cancel security-sensitive prompts.

### Phase 6 — Daemon metadata/graph links

- Persist workspaces, projects, project aliases, runtimes, runtime generations, session-file registry, and leases.
- Index Pi session files and attach daemon links without copying full transcript content by default.
- Add graph node/edge tables for sessions, runtimes, projects, attention, jobs, PAM objects, and Prompt Workbench artifacts.
- Store alias provenance/confidence for path, git root, canonical remote, worktree family, and explicit user aliases.
- Surface alias collisions as attention items instead of silently merging projects.

### Phase 7 — PAM compact integration

- Expose minimal PAM service API for runs/jobs/status.
- Rewrite or shim `pam_run`/`pam_jobs` as daemon-backed adapter tools.
- Show jobs/PAM runs in workbench right rail.

### Phase 8 — Prompt Workbench minimal integration

- Add daemon service records for preparations/artifacts/jobs.
- Frontend preview/insert/export panel can be stubbed initially.
- Preserve invariant: insert/copy/export only, no automatic submit.

### Phase 9 — Hardening and documentation

- Crash/reconnect behavior, diagnostics, logs, body limits, auth docs.
- Run spikes and document unsupported areas.
- Write compatibility matrix for curated bundles.

---

## 8. Package/repo boundary recommendation

### Preferred prototype boundary

Use a **new prototype repo** if the goal is rapid product architecture exploration unconstrained by current package layout. This aligns with the shared brief: existing repo is reference material, not a constraint.

Suggested top-level packages:

```text
packages/protocol              shared JSON schema/types
packages/session-daemon         runtime registry, HTTP/WS, store, brokers
packages/workbench-opentui      OpenTUI/Solid frontend client
packages/pam-core               extracted headless PAM contracts
packages/pam-service            daemon-side PAM service
packages/pam-session-adapter    thin Pi extension bundle
packages/prompt-workbench-core  headless prompt artifacts/recipes
packages/prompt-workbench-service
packages/prompt-workbench-adapter
packages/test-fixtures          fake daemon, dummy-model fixtures
```

### If staying in this repo

Do not mutate current loaded extension boundaries for the v0 spike. Add experimental packages only, avoid root auto-loading, and keep the old extension packages as reference/compatibility shims.

### Boundary rules

- `shared` remains headless; session indexing/graph primitives can inspire daemon storage but should not become PAM-specific.
- `pam-core` has no Pi runtime dependency.
- `pam-service` owns PAM durable state and calls daemon session APIs.
- `pam-session-adapter` registers schemas/hooks only; durable mutations go to service.
- `prompt-workbench-core` prepares artifacts only.
- `prompt-workbench-service` owns artifacts/jobs/exports.
- Workbench frontend owns UI state only, never runtime/session durable state.

---

## 9. Risk register

| Risk | Severity | Mitigation |
|---|---:|---|
| Runtime/session identity confusion | High | Make `runtimeId`, `sessionId`, `runtimeGeneration` first-class; test replacements. |
| Extension rebinding on frontend attach | High | Bind stable daemon UI broker; never bind frontend UI directly. |
| Lease race/stale controller mutation | High | Require lease id + generation for all mutating commands; heartbeat TTL; reject stale tokens. |
| Daemon crash loses live runtimes | Medium | Honest v0 semantics: mark lost, reopen from `sessionFile`, invalidate leases. |
| Pi SDK process-global state leaks across runtimes | High | Curated bundles; avoid per-session provider/theme mutation in v0; document SDK changes needed. |
| Arbitrary Pi UI cannot be serialized | High | Structured brokered UI only; explicit unsupported errors for component factories. |
| PAM storage coupling and dual sources of truth | High | Move toward service-owned SQLite/schema; separate durable orchestration from execution backend. |
| Prompt Workbench state tied to session custom entries | Medium | Daemon artifact store as source of truth; optional Pi breadcrumbs only. |
| Trusted TS registry/workflow code poisons daemon | High | Trust policy, curated definitions, eventual worker/sandbox isolation. |
| Under-specified daemon projections force UI inference | High | Define `SessionSummary`, `TranscriptEntry`, `JobSummary`, `AttentionRequest`, `Lease` projections early. |
| Large transcript rendering overwhelms Solid/OpenTUI | Medium | Spike 5k+ entries; batch text deltas; virtualize/window if needed. |
| Security overconfidence in loopback token | Medium | 0600 token, origin checks, body limits, no token logs; consider UDS later. |
| Graph sidecar corner | High | Use typed nodes/edges/events now; keep Pi JSONL canonical for transcript content but not sole identity model. |
| Project alias mismerge | High | Make `projectId` explicit; path/git-root can auto-link, remote/worktree matches should create review candidates. |
| Transcript privacy creep | Medium | Do not duplicate full transcript content or add FTS without explicit privacy/retention policy. |
| Abort-takeover product danger | High | Unmistakable UI, audit events, explicit policy gating, confirmation where appropriate. |

---

## 10. Acceptance criteria for v0

1. Daemon auto-start/connect works from the workbench using metadata/token files.
2. Daemon can create/open at least two live Pi runtimes concurrently.
3. Workbench lists live runtimes with status, workspace/project, controller, observer count, and current session identity.
4. Workbench attaches to one runtime, loads a snapshot, and receives live message/session events.
5. Composer sends input with explicit mode: `prompt`, `steer`, `follow-up`, `abort-takeover`.
6. Daemon enforces one controller lease per runtime and allows observer-only clients.
7. Stale lease tokens and second controllers cannot mutate runtime state.
8. Daemon persists metadata/links/indexes separately from Pi JSONL.
9. Workbench can restart and reconnect to the daemon without losing live runtime state.
10. If event replay is unavailable, the workbench detects `snapshot_required` and reloads cleanly.
11. Daemon binds a structured extension UI broker and can route at least `confirm` or `select` requests to workbench attention UI.
12. Security-sensitive UI requests default to deny/cancel when no capable controller is attached.
13. Project aliases are inspectable, carry provenance/confidence, and conflicts are not silently merged.
14. PAM/Prompt Workbench/session relationships are queryable as graph edges, not only embedded labels or JSON blobs.
15. PAM compact run/job status appears in the daemon/workbench without session-side durable ownership.
16. Daemon crash behavior is explicit: prior live runtimes are marked lost and can be reopened from persisted session files.
17. No full transcript content is duplicated into daemon storage without explicit privacy/indexing policy.
18. No source or architecture docs outside the new RFC/report target are modified by the research-only work.

---

## 11. Open questions requiring user decision

1. **Prototype location:** new repo, this repo experimental packages, or upstream Pi first?
2. **Daemon crash expectations:** is “live runtimes lost, reopen from session file” acceptable for v0?
3. **Auth transport:** loopback HTTP + token for v0, or Unix domain socket where available?
4. **Storage implementation:** which SQLite runtime/library, migration framework, and service-table ownership model should v0 use?
5. **Project identity:** how should path, git root, canonical remote, and worktree family aliases be merged or kept distinct?
6. **Bundle profile strictness:** what curated extension bundles are allowed in v0, and who approves them?
7. **Minimum brokered UI:** are confirm/select enough for v0, or must input/editor dialogs also work?
8. **Abort-takeover semantics:** should it always clear queues before abort, and should it require extra confirmation?
9. **PAM v0 scope:** just jobs/runs list/status, or actual `pam_run` through daemon-owned child runtimes?
10. **Prompt Workbench v0 scope:** include artifact panels in first prototype, or defer until daemon/session shell is proven?
11. **Privacy/retention defaults:** what daemon metadata, prompt captures, attention bodies, and transcripts may be stored?
12. **Terminal baseline:** which terminal(s) must pass before dogfooding?
13. **Compatibility promise:** should unsupported Pi custom UI produce errors, attention diagnostics, or silent no-ops? Recommendation: explicit diagnostics, never silent.
