# Executive summary

The target product is an **agent operating system / workbench**, not merely a better Pi terminal UI.

The core architectural move is:

```text
global pi-session-daemon
  owns all live Pi AgentSessionRuntime objects
  owns workspace/project/runtime/session metadata
  exposes local HTTP + WebSocket API
  brokers structured extension UI requests
  enforces controller/observer leases
  hosts native agent orchestration and context/artifact preparation services over daemon-owned sessions

OpenTUI/Solid workbench
  reconnectable frontend client
  observes and controls daemon-owned runtimes
  renders daemon projections, transcript snapshots, jobs, attention, and leases
  sends explicit input intents: prompt / steer / follow-up / abort-takeover
```

The old `docs/plans/opentui-pi-frontend/` RFC assumed an in-process OpenTUI frontend that owns one runtime and binds Pi extension UI directly. That model is now superseded. The frontend should own no `AgentSessionRuntime`, no durable agent-orchestration state, no context/artifact preparation state, and no direct extension UI context.

OpenTUI/OpenCode research reinforces that the workbench should be an OpenTUI-native daemon client with normalized stores, reducer-style event ingestion, central keymap/mode handling, portal-backed dialogs, a designed component vocabulary, and deterministic fake-daemon UI tests. OpenCode is useful architecture prior art, not a product blueprint. Brokered extension UI should remain declarative/schema-validated and separate from any future trusted local plugin model.

## Architecture thesis

1. **Daemon owns runtime reality.** All live Pi sessions, including the main user chat, are daemon-owned runtime objects.
2. **Frontend is a controller/view.** OpenTUI/Solid attaches, observes, acquires leases, and sends commands; it can restart without killing daemon-owned runtimes.
3. **Runtime identity and transcript identity are different.** `runtimeId` identifies a live controllable runtime. Pi `sessionId` and `sessionFile` identify transcript state.
4. **Agent orchestration becomes daemon-native.** The durable concepts explored by current PAM—agents, runs, tasks, invocations, policies, manifests, flows, and projections—belong in the daemon/workbench object model. They should not appear as a separate product boundary named PAM.
5. **Context/artifact preparation becomes daemon-native.** The durable concepts explored by current Prompt Workbench—captures, recipes, context bundles, preparations, generation jobs, artifacts, exports, and feedback—belong in daemon/workbench workspace resources. They can feed agents, but they should not be a boundary named after the current package.
6. **Curated bundles replace arbitrary compatibility.** Third-party Pi extension compatibility and native Pi UI parity are non-goals for early versions.
7. **Pi JSONL remains canonical for transcript v0.** Daemon SQLite stores identity, lifecycle, links, service objects, projections, graph nodes/edges, and events.

## Recommended prototype stance

Prefer a new prototype repo for clean product exploration. If developed in this repo, add experimental packages only and do not auto-load them as Pi extensions.

Existing repo code should be treated as reference material. Reuse concepts selectively; do not mechanically carry forward current Pi extension command UIs, current `packages/pam` executor daemon protocol, current `packages/prompt-workbench` overlay/command boundaries, or `ctx.ui.custom()` overlays. In RFC prose, use “agent orchestration” and “context/artifact preparation” for product/domain concepts; reserve “PAM” and “Prompt Workbench” for references to existing packages or research reports.
