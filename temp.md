Below are copy/paste handoff prompts.

## Shared context brief for all researchers

```md
You are researching a proposed redesign of this project’s Pi/PAM/Prompt Workbench architecture.

Current repo: `/Users/oneopane/Documents/code/pi-extensions`

Read first:
- `AGENTS.md`
- `docs/plans/opentui-pi-frontend/`
- `docs/pi-docs/sdk.md`
- `docs/pi-docs/extensions.md`
- `docs/pi-docs/tui.md`
- relevant package `AGENTS.md` files.

Important design direction from user interview:

We are no longer primarily designing an in-process OpenTUI frontend that owns one `AgentSessionRuntime`.

Instead, target architecture is:

```text
global pi-session-daemon
  owns all live Pi runtimes/sessions
  manages workspaces/projects/session links
  exposes local HTTP + WebSocket API
  brokers extension UI requests
  manages controller/observer leases
  manages curated session bundles and capability profiles

PAM service/plugin
  daemon-side orchestration over daemon-owned sessions
  owns durable agents/runs/tasks/invocations/policies/manifests/flows/projections

session adapters/extensions
  thin per-session LLM-visible tool boundaries
  register daemon-backed tools such as pam_run/pam_jobs/pam_final_output
  should not own durable orchestration state

OpenTUI/Solid workbench
  frontend client of daemon
  attaches to any live runtime
  shows session list, running jobs/PAM runs, attention queue, input mode/profile indicator
  sends input as prompt/steer/follow-up/abort-takeover
```

Key decisions:
- Product is an agent workbench / operating system, not merely a better Pi TUI.
- Global daemon first, with workspace/project isolation.
- All sessions, including the main user chat, are daemon-owned.
- Frontend is a client/controller, not runtime owner.
- Backward compatibility with native Pi UI/RPC is a non-goal if nontrivial.
- Arbitrary third-party extension compatibility is a non-goal. Curated extension bundles are acceptable.
- Use OpenTUI Solid (`/tmp/opentui/packages/solid`) for frontend research.
- Prototype may live in a new repo.
- Existing repo is reference material, not a constraint.
- Produce research report only. Do not implement. Do not edit files.
- Critique the design aggressively. Identify invalid assumptions and alternatives.

v0 prototype acceptance criteria:
1. Auto-start/connect to global daemon.
2. Create/open at least two daemon-owned Pi runtimes.
3. OpenTUI/Solid frontend lists sessions with live status.
4. Attach to one session and view live events/messages.
5. Send input with explicit mode: prompt / steer / follow-up / abort-takeover.
6. Enforce single controller lease, allow observers.
7. Persist daemon metadata/links separately from Pi JSONL.
8. Frontend can restart and reconnect to daemon.

Explicit deferred research item:
- Bundle/profile mutation semantics: what can hot-swap, what requires reload/rebind, what requires replacement session.
```

---

## 1. Pi SDK / session lifecycle researcher

```md
Use the shared context brief.

Task: Research whether Pi SDK/runtime can support a global daemon that owns multiple live sessions/runtimes.

Focus areas:
- `createAgentSession()`
- `createAgentSessionRuntime()`
- `AgentSessionRuntime` replacement APIs
- `bindExtensions()`
- event subscription lifecycle
- `prompt`, `steer`, `followUp`, `abort`
- session switching/forking/tree navigation
- extension UI context binding/rebinding
- dynamic tools / active tool changes if available
- reload/resource discovery behavior
- limitations of current Pi SDK exports vs internal APIs

Read:
- `docs/pi-docs/sdk.md`
- `docs/pi-docs/extensions.md`
- `docs/pi-docs/tui.md`
- installed Pi types/source if needed under `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent`
- current PAM SDK dispatch code:
  - `packages/pam/src/sdkDispatch.ts`
  - `packages/pam/src/core/runtime/modelExecutor.ts`
  - `packages/pam/src/core/runtime/sdkSessionWorkerBackend.ts`

Deliver report with:
1. Executive summary: viable / not viable / uncertain.
2. Exact SDK capabilities we can rely on.
3. Footguns for daemon-owned multiple runtimes.
4. What requires public Pi SDK changes.
5. How to model `runtimeId` vs `sessionId/sessionFile`.
6. How to attach/send prompt/steer/follow-up/abort to live sessions.
7. How extension UI should be rebound/brokered.
8. What assumptions in the proposed design are wrong or risky.
9. Recommended v0 session lifecycle architecture.
```

---

## 2. Current PAM decomposition researcher

```md
Use the shared context brief.

Task: Decompose current `packages/pam` into proposed future layers:
- `pam-core`
- `pam-service`
- `pam-session-adapter`
- `pam-ui` / frontend views
- legacy compatibility, if nearly free

Read:
- `packages/pam/AGENTS.md`
- `packages/pam/README.md`
- `packages/pam/docs/compact-llm-api.md`
- `packages/pam/docs/pam-vs-pi-subagents-architecture.md`
- `packages/pam/docs/ui-ux-design.md`
- `packages/pam/src/**` selectively, especially:
  - storage/core/runtime/registry/policy/manifest/projections
  - `src/registerCoreTools.ts`
  - `src/registerOpsTools.ts`
  - `src/registerUi.ts`
  - `src/facade/*`
  - `src/core/executor/*`

Research questions:
- Which PAM modules are already headless and reusable?
- Which modules are tightly coupled to Pi extension APIs?
- Which current “tools” should become daemon-service API calls?
- What should remain session-side because it must run inside LLM tool/event hooks?
- Where should flow execution live?
- What current daemon code exists, and why is it insufficient for live attach?
- What should be rewritten rather than extracted?

Deliver report with:
1. Proposed package/module split.
2. File/module mapping table: keep / move / rewrite / delete.
3. Risks from current storage/runtime coupling.
4. How PAM tools become thin daemon-backed session adapters.
5. Capability/bundle implications for PAM sessions.
6. What assumptions in the proposed architecture are wrong or incomplete.
7. Recommended migration path, but no implementation.
```

---

## 3. Daemon protocol / API researcher

```md
Use the shared context brief.

Task: Design and critique the daemon API/protocol for v0.

Target:
- local loopback HTTP + WebSocket first
- token auth via private token file
- transport-agnostic JSON envelopes
- single controller lease, many observers
- attach to runtime/session
- bidirectional session events and UI requests
- input modes: prompt, steer, follow-up, abort-takeover
- separate APIs now, graph-shaped API later

Read:
- existing PAM daemon code:
  - `packages/pam/src/core/executor/daemonProtocol.ts`
  - `packages/pam/src/core/executor/daemonServer.ts`
  - `packages/pam/src/core/executor/daemonClient.ts`
  - `packages/pam/src/core/executor/activeSessionRegistry.ts`
- Pi RPC docs for inspiration only:
  - `docs/pi-docs/rpc.md`
- Pi SDK docs:
  - `docs/pi-docs/sdk.md`

Design:
- process lifecycle: on-demand global daemon
- endpoint/token metadata file
- client identity
- observer/controller leases
- event subscription
- session/runtimes API
- workspace/project API
- PAM domain API
- extension UI request routing:
  - simple notify/status globally visible
  - dialogs to attached frontend or attention queue
  - security-sensitive requests policy-default
  - `ctx.ui.custom()` requires attached interactive client
- daemon crash v0: live runtimes lost, reopen from persisted session file

Deliver report with:
1. Proposed API surfaces.
2. WebSocket message envelope examples.
3. HTTP endpoint examples.
4. Lease/control model.
5. UI request routing model.
6. Auth/security model.
7. Crash/reconnect behavior.
8. Risks and alternatives.
9. What must be proven in v0.
```

---

## 4. OpenTUI/Solid workbench researcher

```md
Use the shared context brief.

Task: Redesign the OpenTUI frontend from scratch as a daemon-client workbench.

Important:
- Do NOT adapt the old `docs/plans/opentui-pi-frontend/` architecture except as historical context.
- The old RFC assumed an in-process SDK host; this new design assumes a daemon client.
- Use OpenTUI Solid, not direct core renderables as the primary UI approach.

Read:
- `/tmp/opentui/packages/solid/README.md`
- `/tmp/opentui/packages/solid/examples/`
- `/tmp/opentui/packages/solid/tests/`
- relevant `/tmp/opentui/packages/core` docs/source for renderer/input/scrollbox/textarea/select/testing
- old `docs/plans/opentui-pi-frontend/` only to identify what is obsolete/reusable

Target v0 UI:
- connect/autostart daemon
- session list with live status
- focused session transcript/editor
- running jobs/PAM runs panel
- attention queue
- current input delivery mode/profile indicator
- attach as observer/controller
- send prompt/steer/follow-up/abort-takeover
- frontend restart reconnects to daemon

Deliver report with:
1. Proposed OpenTUI/Solid app architecture.
2. Component tree/layout sketch.
3. State management model for daemon streams.
4. Keyboard/input mode design.
5. How attention/UI requests appear.
6. Testing strategy using OpenTUI/Solid test utilities.
7. Which parts of old RFC are obsolete.
8. What OpenTUI/Solid limitations require code spikes.
9. Recommended v0 frontend implementation plan.
```

---

## 5. Storage / graph substrate researcher

```md
Use the shared context brief.

Task: Research daemon persistence and future graph-native substrate.

Current decision:
- MVP keeps Pi JSONL session files as canonical transcript.
- Daemon organizes session files and maintains metadata/indexes/links.
- Long term, design should anticipate replacing Pi session model with a global graph-native substrate.

Read:
- `packages/shared/README.md`
- `packages/shared/src/pi/session-index/**`
- `packages/pam/src/store.ts`
- `packages/pam/src/core/storage/**`
- `packages/pam/src/kernel/**`
- `packages/pam/src/services/projections.ts`
- Pi session docs:
  - `docs/pi-docs/session-format.md`
  - `docs/pi-docs/sessions.md`

Research questions:
- What should daemon store canonically?
- What remains in Pi JSONL?
- How to model workspace/project/session/runtime IDs?
- How to link repos by explicit project ID plus aliases:
  - path
  - git root
  - canonical remote
  - worktree family
- What indices are needed for performance?
- How should PAM objects, Prompt Workbench artifacts, and sessions become graph nodes/edges?
- How to avoid painting ourselves into a sidecar-store corner?

Deliver report with:
1. Proposed MVP store schema.
2. Proposed graph object model.
3. Node/edge types.
4. Session file organization strategy.
5. Project/workspace linking strategy.
6. Indexing strategy.
7. Migration path toward graph-native transcript substrate.
8. Risks with current PAM/shared stores.
9. Invalid assumptions / alternative designs.
```

---

## 6. Prompt Workbench decomposition researcher

```md
Use the shared context brief.

Task: Decompose current Prompt Workbench into daemon/workbench architecture.

Target split:
- `prompt-workbench-core`
  - recipes, capture/context/artifact schemas, validation, rendering
- `prompt-workbench-service`
  - generation, artifact persistence, exports, dynamic command specs
- `prompt-workbench-session-adapter`
  - optional daemon-backed tools/commands visible in selected sessions
- OpenTUI/Solid frontend UI
  - panels, preview, artifact inspector, export flow

Read:
- `packages/prompt-workbench/AGENTS.md`
- `packages/prompt-workbench/README.md`
- `packages/prompt-workbench/**/*.ts`
- `packages/shared/src/prompt/**`
- existing Prompt Workbench tests
- Pi extension docs for current coupling context

Research questions:
- Which modules are already headless?
- Which are tied to `ExtensionCommandContext` / `ctx.ui.custom()`?
- What should become daemon service API?
- What should be frontend-only?
- Should model generation happen inside a daemon-owned session or separate service call?
- How do prompt artifacts link into workspace/session graph?
- What current functionality should be dropped or rewritten?

Deliver report with:
1. Module decomposition map.
2. Proposed service API.
3. Proposed frontend UI surfaces.
4. Session adapter/tool needs, if any.
5. Artifact/storage graph links.
6. Risks from current extension architecture.
7. Recommended extraction/rewrite plan.
8. Critique of assumptions.
```

---

## 7. Integrator prompt

```md
Use the shared context brief and all specialist research reports.

Task: Synthesize final architecture direction and produce proposed final documentation plan.

Do not implement code.

Inputs:
- Pi SDK/session lifecycle report
- PAM decomposition report
- daemon protocol/API report
- OpenTUI/Solid frontend report
- storage/graph substrate report
- Prompt Workbench decomposition report
- existing `docs/plans/opentui-pi-frontend/`

Produce:
1. Final architecture summary.
2. Decisions confirmed.
3. Decisions tentative.
4. Deferred research items.
5. Invalidated assumptions from the old RFC.
6. Recommended new docs/RFC file structure.
7. Proposed v0 implementation phases.
8. Package/repo boundary recommendation.
9. Risk register.
10. Acceptance criteria for v0.
11. Open questions requiring user decision.

Important:
- Prefer a new superseding RFC over patching old OpenTUI RFC.
- Treat old OpenTUI RFC as historical context.
- Prioritize global daemon + OpenTUI/Solid workbench.
- Backward compatibility with native Pi/RPC is non-goal if nontrivial.
- Be explicit where evidence is missing.
```
