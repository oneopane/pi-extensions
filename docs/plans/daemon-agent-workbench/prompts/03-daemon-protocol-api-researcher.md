# Daemon protocol / API researcher handoff

## Shared context brief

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
- Produce research report only. Do not implement code. Do not edit source files or architecture docs except your assigned report file in `docs/plans/daemon-agent-workbench/reports/`.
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


## Report output

Write your final report to:

```text
docs/plans/daemon-agent-workbench/reports/03-daemon-protocol-api-report.md
```

Create the `reports/` directory if needed. Do not modify other files.

## Specialist prompt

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
