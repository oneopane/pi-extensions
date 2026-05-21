# Prompt Workbench decomposition researcher handoff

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
docs/plans/daemon-agent-workbench/reports/06-prompt-workbench-decomposition-report.md
```

Create the `reports/` directory if needed. Do not modify other files.

## Specialist prompt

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
