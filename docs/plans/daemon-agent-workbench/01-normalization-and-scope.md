# Normalization and scope

This document resolves inconsistencies across the research reports and defines the first scope cut.

## Canonical terminology

Use these terms consistently:

| Term | Meaning |
|---|---|
| `runtimeId` | Daemon-owned live `AgentSessionRuntime` handle. This is the primary control-plane identity. |
| `runtimeGeneration` | Monotonic daemon generation, incremented whenever a runtime's current Pi session is replaced. |
| `sessionId` | Pi JSONL header/session identity. Not a live control handle. |
| `sessionFile` | Canonical Pi JSONL transcript path. |
| `sessionFileId` | Daemon row/id for a known transcript file. |
| `workspaceId` | Durable user/workbench scope. |
| `projectId` | Explicit durable project identity independent of paths/remotes. |
| `clientId` / `connectionId` | Frontend identity / WebSocket connection identity. |
| `leaseId` / `leaseGeneration` | Controller lease fencing identity. Required for mutating runtime commands. |

## API naming decision

Standardize early daemon API naming around **runtimes** for live controllable objects.

Use:

```text
GET  /v0/runtimes
POST /v0/runtimes
GET  /v0/runtimes/:runtimeId
GET  /v0/runtimes/:runtimeId/messages
POST /v0/runtimes/:runtimeId/input
POST /v0/runtimes/:runtimeId/abort
POST /v0/runtimes/:runtimeId/leases/controller
DELETE /v0/runtimes/:runtimeId/leases/controller/:leaseId
```

Reserve session-oriented APIs for transcript/session-file resources:

```text
GET /v0/session-files
GET /v0/session-files/:sessionFileId
GET /v0/session-files/:sessionFileId/index
```

Do **not** use `/v0/sessions/:id/input` for live input unless `id` is explicitly a runtime alias. That naming blurs runtime/session identity and should be avoided.

## Product/domain naming

Use **agent orchestration** for the general daemon-native domain that covers agents, runs, tasks, invocations, policies, manifests, flows, registries, final-output capture, and projections.

Do **not** define the future product boundary around “PAM.” Current `packages/pam` is prior art and likely a major code source, but the RFC should not inherit its package seams, names, daemon API, or UI boundaries as architecture constraints.

Allowed usages:

- “current PAM package” when discussing existing code;
- “PAM research report” when citing source research;
- legacy tool names such as `pam_run` only when discussing compatibility adapters.

Preferred product terms:

- agent orchestration domain;
- orchestration service;
- orchestration run/job/task/invocation;
- orchestration session adapter;
- runs/jobs/workflows panel.

Use **context/artifact preparation** for the general daemon-native domain that covers captures, context sources, context bundles, recipes, preparations, generation/refinement jobs, prompt artifacts, exports, insertion/link actions, feedback, and provenance.

Do **not** define the future product boundary around “Prompt Workbench.” Current `packages/prompt-workbench` is prior art and likely a code source, but the RFC should not inherit its extension-command UI, overlay model, package seams, or persistence assumptions as architecture constraints.

Allowed usages:

- “current Prompt Workbench package” when discussing existing code;
- “Prompt Workbench research report” when citing source research;
- legacy command names only when discussing compatibility adapters.

Preferred product terms:

- context/artifact preparation domain;
- context source / capture / context bundle;
- recipe / preparation / generation job;
- artifact / export / feedback event;
- artifact inspector / context panel / preparation panel;
- explicit insert/copy/export/link action.

## Scope cuts

### v0 core: daemon-owned runtime control

Must prove:

1. Auto-start/connect to local daemon using metadata/token files.
2. Create/open at least two daemon-owned Pi runtimes concurrently.
3. OpenTUI/Solid frontend lists live runtimes with status.
4. Attach to one runtime and render snapshot + live events.
5. Send input with explicit mode: `prompt`, `steer`, `follow-up`, `abort-takeover`.
6. Enforce one controller lease per runtime and allow observers.
7. Persist daemon metadata/links separately from Pi JSONL.
8. Frontend restart reconnects without losing daemon-owned live runtime state.
9. Daemon crash semantics are honest: live runtimes are lost; persisted session files can reopen; UI marks runtimes lost.

### v0.5: structured UI broker and attention

Add after v0 core works:

1. Stable daemon-side extension UI broker per runtime/session binding.
2. Attention queue projection.
3. Broker `notify`, `status`, `confirm`, and `select`.
4. Keep `input` and `editor` broker requests for v1/later unless a spike proves they are cheap and safe.
5. Safe defaults when no capable controller is attached.
6. Explicit diagnostics for unsupported arbitrary Pi `ctx.ui.custom()` / component factories.

### v1: service integrations

Add after runtime/control plane stabilizes:

1. Agent orchestration APIs for runs/jobs/status.
2. Thin orchestration session-adapter tools backed by daemon calls.
3. Context/artifact preparation records for captures, recipes, context bundles, preparations, artifacts, exports, and generation jobs.
4. OpenTUI/Solid panels for orchestration jobs/runs and context/artifact preparation records.
5. Graph links between projects, runtimes, sessions, orchestration objects, context bundles, and artifacts.

## Required early spikes

Run these before committing to a detailed implementation schedule:

1. Multiple `AgentSessionRuntime` objects in one daemon process.
2. Session replacement lifecycle: `newSession`, `switchSession`, `fork`, unsubscribe/resubscribe, `runtimeGeneration` fencing.
3. Stable extension UI broker binding without rebinding on frontend attach.
4. OpenTUI/Solid controlled `textarea` behavior and submit/newline keybindings.
5. OpenTUI/Solid transcript scale with thousands of entries and high-rate deltas.
6. WebSocket replay vs snapshot recovery after frontend restart.
7. Minimal `confirm`/`select` brokered UI request round trip.

## Explicit non-goals for early versions

- Native Pi UI parity.
- Arbitrary third-party Pi extension compatibility.
- Treating existing Pi RPC as the daemon API.
- Hot-swapping arbitrary bundles/profiles without a documented lifecycle model.
- Full graph-native transcript replacement in v0.
- Automatic submission of generated prompt artifacts.
