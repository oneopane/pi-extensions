# System architecture

## Purpose

The daemon agent workbench is a multi-session agent operating system for Pi. Its primary product object is not a terminal window or a single transcript; it is a set of daemon-owned live runtimes that can be observed, attached to, controlled, linked to projects, and orchestrated by daemon-native services such as agent orchestration and context/artifact preparation.

The architecture intentionally separates:

- **runtime ownership**: the daemon owns live `AgentSessionRuntime` objects;
- **human interaction**: frontends observe/control those runtimes through a product API;
- **durable orchestration**: daemon-native agent orchestration owns jobs, runs, tasks, policies, manifests, flows, and projections;
- **LLM-visible session tools**: thin adapters expose curated tools inside Pi sessions and delegate durable behavior to daemon services.

## Top-level shape

```text
┌──────────────────────────────────────────────────────────────────────┐
│                         OpenTUI/Solid workbench                      │
│  reconnectable client; renders projections; acquires leases;          │
│  sends input intents; answers structured attention/UI requests         │
└───────────────▲───────────────────────────────────────────┬──────────┘
                │ HTTP snapshots/mutations                  │ WebSocket events/UI
                │                                           │
┌───────────────┴───────────────────────────────────────────▼──────────┐
│                         pi-session-daemon                             │
│                                                                       │
│  RuntimeRegistry        Workspace/Project graph       Event bus        │
│  Controller leases      Extension UI broker           Capability mgr   │
│  Session-file index     Attention queue               Local auth       │
│                                                                       │
│  ┌────────────────────┐   ┌──────────────────────┐                    │
│  │ Orchestration svc  │   │ Context/artifact svc│                    │
│  │ runs/jobs/policy   │   │ prep/artifacts/jobs │                   │
│  └────────────────────┘   └──────────────────────┘                    │
└───────────────▲───────────────────────────────────────────┬──────────┘
                │ owns SDK objects                           │ persists metadata
                │                                            │
┌───────────────┴───────────────────────┐        ┌──────────▼──────────┐
│ daemon-owned Pi runtimes               │        │ daemon SQLite store  │
│ one AgentSessionRuntime per runtimeId  │        │ graph/events/links   │
│ current AgentSession per generation    │        │ projections/leases   │
└────────────────────────────────────────┘        └─────────────────────┘
```

## Core components

### Pi session daemon

The daemon is the only process that owns live Pi SDK runtime handles.

Responsibilities:

- create, open, dispose, and track daemon-owned `AgentSessionRuntime` objects;
- assign stable `runtimeId` values and increment `runtimeGeneration` on session replacement;
- subscribe to each current `AgentSession` and fan out normalized runtime events;
- expose HTTP APIs for snapshots and mutations;
- expose WebSocket streams for runtime, lease, attention, UI, agent-orchestration, and context/artifact events;
- enforce one controller lease per runtime and allow many observers;
- bind stable daemon-side extension UI brokers to sessions;
- maintain workspace/project identity, session-file registry, and graph links;
- persist daemon-owned metadata and projections separately from Pi JSONL;
- host daemon-side services such as agent orchestration and context/artifact preparation.

The daemon is not Pi RPC v2. It is a product API over live runtimes, durable service objects, and workbench projections.

### Runtime registry

The `RuntimeRegistry` is the daemon's live control plane.

```text
runtimeId -> RuntimeRecord
  runtime: AgentSessionRuntime
  runtimeGeneration: number
  workspaceId/projectId/cwd/agentDir
  current sessionId/sessionFile/sessionFileId
  bundleId/profileId/version
  controllerLease?
  observers
  extensionUiBroker
  event ring buffer / replay cursor
  sidecar metadata links
```

A runtime is a live mutable host. Its current Pi session can be replaced by `newSession`, `switchSession`, `fork`, or import operations. Therefore `runtimeId` must not be confused with Pi `sessionId`.

### Workspace/project graph

The daemon owns stable workspace and project identity.

- `workspaceId` is the user/workbench scope.
- `projectId` is an explicit durable project identity.
- Paths, git roots, remotes, worktree families, and project markers are aliases with provenance and confidence.

The graph links runtimes, session files, projects, orchestration objects, context bundles, artifacts, attention items, and jobs. v0 can store this in SQLite, but the schema should be graph-shaped from the beginning.

### Event bus and projections

The daemon normalizes raw Pi, agent-orchestration, and service events into stable workbench projections.

Key projections:

- `RuntimeSummary`
- `TranscriptProjection` / `TranscriptEntry`
- `ControllerLease`
- `AttentionRequest`
- `JobSummary`
- `OrchestrationRunSummary`
- `ArtifactSummary`
- `WorkspaceSummary`
- `ProjectSummary`

The frontend should not infer product state from raw Pi JSONL or arbitrary Pi event payloads. It should consume snapshots plus ordered daemon events.

### Controller/observer lease service

Only one client can control a runtime at a time. Mutating operations require a valid lease token and generation.

Observers may:

- attach to live events;
- view snapshots;
- draft local text;
- request control.

Controllers may:

- send `prompt`, `steer`, `follow-up`, and `abort-takeover` inputs;
- answer controller-required attention requests;
- mutate runtime state through approved daemon APIs.

All controller-sensitive actions should be auditable.

### Extension UI broker

Pi extensions still expect a `ctx.ui` surface. In daemon architecture, sessions receive a stable daemon-side broker, not a frontend object.

```text
Pi extension ctx.ui
  -> DaemonExtensionUiBroker
      -> attached controller if capable
      -> attention queue if unattended or approval-oriented
      -> safe default / timeout / explicit unsupported diagnostic
```

The broker should support a curated structured subset first: `notify`, `status`, `confirm`, and `select`. `input`/`editor` are v1/later unless a spike changes the decision. Arbitrary Pi TUI component factories and `ctx.ui.custom()` are not a general compatibility promise.

### Agent orchestration domain

Agent orchestration is a daemon-native product domain, not a separate surface named after the current PAM package.

Responsibilities:

- own agents, runs, tasks, invocations, policies, manifests, flows, registries, and projections;
- create/control daemon-owned child runtimes through daemon APIs;
- expose run/job/status/projection APIs as part of the daemon product API;
- receive policy/final-output/tool-hook calls from thin session adapters.

The current `packages/pam` codebase is valuable prior art and may supply reusable types, flow algebra, policy logic, projections, and storage concepts. Its package boundaries, executor daemon, command UI, and public names should not define the future architecture. In product/RFC language, prefer “agent orchestration,” “orchestration service,” “runs,” “jobs,” “tasks,” and “workflows.”

### Context/artifact preparation domain

Context/artifact preparation is a daemon-native workspace domain. It can feed agents and orchestration runs, but it is not owned by agent orchestration and should not be defined by the current Prompt Workbench package boundary.

Responsibilities:

- own preparations, recipes, context bundles, generation jobs, artifacts, exports, and feedback;
- link artifacts to projects, sessions, orchestration runs, and downstream outcomes;
- expose preview/insert/copy/export APIs;
- ensure generated prompts are never automatically submitted as model turns.

### Session adapters and curated bundles

Session adapters are thin Pi extensions loaded into daemon-owned sessions.

They may:

- register LLM-visible daemon-backed tools;
- participate in Pi session hooks that must run inside the session pipeline;
- attach current runtime/session/profile metadata to daemon calls;
- return bounded fallback messages when the daemon service is unavailable.

They must not:

- own durable agent-orchestration or context/artifact preparation state;
- mutate daemon storage directly;
- assume native Pi UI is attached;
- rebind frontend UI on each client attach.

### OpenTUI/Solid workbench

The workbench is a reconnectable daemon client.

Responsibilities:

- auto-start/connect to the daemon;
- show runtime list, live status, transcript, composer, runs/jobs panel, attention queue, lease/mode/profile indicators;
- attach as observer or controller;
- send explicit input intents;
- respond to structured UI/attention requests;
- recover from disconnect by replaying events or reloading snapshots.

It must not instantiate `AgentSessionRuntime`, bind Pi extensions, parse Pi JSONL as its primary state source, or own durable service state.

## Data and control flows

### Attach and observe

```text
client -> daemon: GET /v0/runtimes
client -> daemon: WS client.hello
client -> daemon: runtime.attach(runtimeId, mode=observer)
daemon -> client: runtime snapshot + event cursor
daemon -> client: runtime events, transcript updates, lease events, attention events
```

### Acquire control and send input

```text
client -> daemon: POST /v0/runtimes/:runtimeId/leases/controller
daemon -> client: leaseId + leaseGeneration + expiresAt
client -> daemon: POST /v0/runtimes/:runtimeId/input
  { mode: "prompt" | "steer" | "follow-up" | "abort-takeover", leaseId, leaseGeneration, text }
daemon -> runtime: session.prompt/steer/followUp/clearQueue+abort+prompt
daemon -> clients: input accepted/rejected + runtime events
```

### Session replacement

```text
runtime operation -> AgentSessionRuntime replaces current AgentSession
daemon before-invalidate hook:
  close old UI requests
  unsubscribe old session
  mark old generation closed
daemon rebind hook:
  increment runtimeGeneration
  bind daemon UI broker to new session
  subscribe new session
  emit runtime.session_replaced
  update sessionId/sessionFile links
```

### Brokered extension UI request

```text
Pi extension -> ctx.ui.confirm/select/etc.
DaemonExtensionUiBroker -> daemon attention/event bus
attached controller -> responds via workbench UI
daemon -> broker -> Pi extension receives result
```

If no capable controller is attached, the request becomes an attention item or resolves to a safe default according to policy.

## Architecture invariants

1. Daemon-owned runtime handles are never owned by frontends.
2. `runtimeId` is the live control identity; `sessionId/sessionFile` are transcript identities.
3. Frontend attach/control never triggers extension rebinding.
4. All runtime mutations require daemon validation and, when applicable, a controller lease.
5. Pi JSONL remains canonical for v0 transcript content; daemon store is canonical for daemon-owned metadata and service objects.
6. Agent orchestration and context/artifact preparation state belongs in daemon services, not in session adapters.
7. Unsupported extension UI must fail visibly or create diagnostics; no silent compatibility no-ops.
8. Generated prompt artifacts are inserted/copied/exported only by explicit controller action and never auto-submitted.

## Version scope

- **v0 core** proves daemon-owned runtime control and reconnect.
- **v0.5** adds structured UI broker and attention queue.
- **v1** adds agent orchestration and context/artifact preparation integrations.

This scope split is defined in `01-normalization-and-scope.md` and should constrain implementation planning.
