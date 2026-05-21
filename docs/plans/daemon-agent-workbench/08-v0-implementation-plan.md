# v0 implementation plan

Draft status: substantive draft.

This document turns the accepted v0 core scope into an ordered implementation plan. It is intentionally implementation-facing, but still RFC-level: exact package names, libraries, and milestones can change after spikes.

The v0 goal is not to build every future workbench surface. The v0 goal is to prove the hardest architecture claim:

> A local daemon can own multiple live Pi runtimes while a reconnectable OpenTUI/Solid client observes, controls, and survives restart without owning runtime lifecycle.

## v0 product slice

v0 must demonstrate:

1. app-owned daemon discovery/auth under `WORKBENCH_HOME`;
2. local HTTP + WebSocket protocol with typed envelopes;
3. daemon-created Pi JSONL sessions organized/registered by the daemon;
4. at least two daemon-owned live runtimes in one daemon process;
5. runtime snapshots plus live event fan-out;
6. controller lease enforcement with observers;
7. explicit runtime input modes: `prompt`, `steer`, `follow-up`, `abort-takeover`;
8. OpenTUI/Solid runtime list, transcript view, composer, lease state, and reconnect state;
9. daemon metadata/index persistence in SQLite beside Pi JSONL transcript files;
10. frontend restart reconnects to live daemon runtimes;
11. daemon restart honestly marks previous live runtimes `lost` and offers reopen from known session files.

v0.5 then proves brokered extension UI and attention with `notify`, `status`, `confirm`, and `select`. `input`/`editor` broker requests are v1/later unless an implementation spike proves they are cheap and safe.

## Implementation stance

### Recommended prototype location

Prefer a new prototype repo for clean product exploration. If work begins in this repo, use experimental packages or apps that are **not** auto-loaded as Pi extensions.

Suggested shape, independent of exact repo:

```text
apps/
  workbench-daemon/        # daemon binary/process
  workbench-tui/           # OpenTUI/Solid client
packages/
  workbench-protocol/      # shared IDs, envelopes, schemas, fixtures
  workbench-store/         # SQLite migrations/store helpers
  workbench-runtime/       # Pi SDK runtime adapter, registry, events
  workbench-test-harness/  # fake daemon, fixtures, dummy-model helpers
```

If a flatter prototype is faster, keep the same logical boundaries. Do not let UI code import live Pi SDK runtime handles.

### Source reuse policy

Reuse concepts selectively from existing packages:

- Pi SDK session/runtime setup patterns;
- current daemon/protocol lessons from existing orchestration code;
- current flow/policy/projection ideas for future agent orchestration;
- current context/artifact preparation concepts for future workspace resources;
- shared headless form/toolbox primitives where useful.

Do not copy forward:

- current extension command UI as product UX;
- current package names as future domain boundaries;
- native Pi UI compatibility glue as a requirement;
- direct frontend ownership of `AgentSessionRuntime`;
- arbitrary `ctx.ui.custom()` compatibility.

## Build order overview

```text
0. Tooling and spike gates
1. Protocol/types/fixtures + fake daemon first
2. Store/discovery/auth daemon shell
3. Runtime registry vertical slice
4. Snapshot/event fan-out + replay baseline
5. Controller lease + explicit input modes
6. OpenTUI/Solid vertical slice
7. Persistence/reconnect/lost-runtime recovery
8. v0 hardening and acceptance tests
9. v0.5 brokered UI slice
```

The order is deliberate: define types and fake daemon before building the UI; prove daemon ownership before polishing screens; enforce leases before accepting rich input; measure OpenTUI performance before hardening transcript UX.

## Phase 0 — Tooling and spike gates

Purpose: avoid late surprises in OpenTUI packaging, SQLite tooling, and Pi SDK runtime concurrency.

Deliverables:

- choose prototype repo/package structure;
- validate TypeScript/JSX config for `@opentui/solid`;
- validate Bun/preload/runtime assumptions;
- choose SQLite library and migration approach;
- choose ID generation library/convention;
- choose schema validation library for protocol payloads;
- run a tiny Pi SDK multi-runtime smoke spike;
- record spike outcomes under `docs/plans/daemon-agent-workbench/spikes/` or equivalent.

Exit criteria:

- a minimal OpenTUI/Solid app can run and be tested;
- a minimal daemon process can bind local HTTP and WebSocket;
- a minimal SQLite DB can migrate/open under temp `WORKBENCH_HOME`;
- two SDK runtimes can be constructed or the blocker is documented.

## Phase 1 — Protocol/types/fixtures + fake daemon

Purpose: establish the contract before daemon and UI drift apart.

Deliverables:

- shared TypeScript protocol types:
  - IDs;
  - HTTP result envelope;
  - WebSocket envelope;
  - `RuntimeSummary`;
  - `RuntimeSnapshot`;
  - `TranscriptProjection` / `TranscriptEntryView`;
  - `ControllerLeaseSummary`;
  - `AttentionSummary` placeholder;
  - `RuntimeInputRequest` / response;
  - protocol errors;
- schema validators for external payloads;
- golden JSON fixtures:
  - empty bootstrap;
  - two-runtime bootstrap;
  - observer snapshot;
  - controller snapshot;
  - lost-runtime snapshot;
  - transcript append events;
  - stale generation rejection;
  - lease conflict;
- fake daemon transport usable by reducer and OpenTUI tests;
- pure client reducer tests for snapshot/event application.

Do first:

- `GET /v0/health` fixture;
- `GET /v0/bootstrap` fixture;
- `GET /v0/runtimes` fixture;
- runtime snapshot fixture;
- WebSocket `runtime.event` fixture;
- runtime input command fixture.

Exit criteria:

- frontend store can be tested against fake snapshots/events without a real daemon;
- stale `runtimeGeneration` and stale lease test cases exist before implementation.

## Phase 2 — Store/discovery/auth daemon shell

Purpose: make the daemon a real local service with app-owned state.

Deliverables:

- `WORKBENCH_HOME` resolution with prototype default such as `~/.agent-workbench`;
- daemon metadata file:
  - `$WORKBENCH_HOME/daemon/session-daemon.json`;
- daemon token file:
  - `$WORKBENCH_HOME/daemon/session-daemon.token`;
- metadata/token file permissions and redaction rules;
- start lock to avoid duplicate daemon autostarts;
- `GET /v0/health`;
- `GET /v0/daemon/info`;
- `GET /v0/bootstrap`;
- bearer-token auth for HTTP and WebSocket;
- SQLite migration bootstrap:
  - schema metadata;
  - workspaces/projects;
  - runtimes;
  - session files;
  - controller leases;
  - daemon events;
  - attention placeholder;
- graceful shutdown path.

Exit criteria:

- client can discover existing daemon or autostart one;
- invalid/missing token is rejected;
- daemon writes app-owned metadata and DB;
- daemon can restart and read persisted metadata.

## Phase 3 — Runtime registry vertical slice

Purpose: prove the daemon can own live Pi runtime handles.

Deliverables:

- `RuntimeRegistry` in daemon memory;
- runtime record persistence split:
  - live SDK handles in memory only;
  - runtime summary/session refs in SQLite;
- `POST /v0/runtimes` create new runtime/session;
- `GET /v0/runtimes` list runtime summaries;
- `GET /v0/runtimes/:runtimeId/snapshot`;
- session-file registry for daemon-created JSONL;
- Pi session subscription -> normalized daemon events;
- at least two simultaneous runtimes;
- temporary/basic curated extension bundle support, even if minimal.

Implementation notes:

- allocate `runtimeId` before SDK construction;
- dispose partial SDK handles on construction failure;
- register `sessionFileId` as soon as a transcript file is known;
- use `runtimeGeneration = 1` for initial session binding;
- persist enough to mark runtime `lost` after daemon crash.

Exit criteria:

- two live runtimes can stream/list independently;
- runtime snapshots distinguish `runtimeId`, Pi `sessionId`, and `sessionFileId`;
- daemon-created sessions are under app-owned storage when SDK APIs allow it.

## Phase 4 — Snapshot/event fan-out + replay baseline

Purpose: make frontend reconnect a first-class path.

Deliverables:

- in-memory event bus;
- runtime-scoped sequence numbers;
- event IDs for idempotency;
- WebSocket `client.hello`;
- `runtime.attach` / `runtime.detach`;
- runtime event fan-out to observers;
- transcript append/update projection events;
- lease events placeholder;
- bounded in-memory replay buffer;
- snapshot-required fallback when replay cursor is unavailable;
- reducer tests for duplicate/replayed events.

v0 replay can be pragmatic:

- use in-memory ring buffer while daemon is alive;
- on frontend reconnect, replay from cursor when available;
- if cursor is too old, return `snapshot_required` and reload snapshot;
- persisted daemon events may exist for audit/projection, but do not require full event-sourced runtime replay in v0.

Exit criteria:

- frontend disconnect/reconnect during daemon uptime recovers via replay or snapshot;
- duplicate event application is idempotent;
- event gaps are visible as diagnostics.

## Phase 5 — Controller lease + explicit input modes

Purpose: make control safe before building richer UX.

Deliverables:

- `POST /v0/runtimes/:runtimeId/leases/controller`;
- lease renew and release endpoints;
- optional takeover-request endpoint or explicit policy placeholder;
- exclusive controller lease per runtime;
- lease TTL and heartbeat/renewal;
- runtime input endpoint:
  - `POST /v0/runtimes/:runtimeId/input`;
- input validation:
  - runtime exists;
  - state allows input;
  - `expectedRuntimeGeneration` matches;
  - lease id/generation matches;
  - mode is allowed by state/profile;
  - idempotency token not seen;
- mode dispatch:
  - `prompt` -> normal prompt when idle;
  - `steer` -> steering while streaming;
  - `follow-up` -> queued/continued follow-up;
  - `abort-takeover` -> policy-gated abort/takeover path or explicit rejection if not enabled;
- accepted/rejected events.

Minimal v0 behavior may reject a mode when runtime state or profile does not support it, but the protocol and UI must carry the explicit mode. Avoid implicit conversion from prompt to steer/follow-up.

Exit criteria:

- observers cannot mutate runtime;
- stale lease is rejected;
- stale generation is rejected;
- all four input modes have explicit accepted/rejected behavior;
- accepted prompt produces deterministic transcript/event changes with dummy model or fake runtime.

## Phase 6 — OpenTUI/Solid vertical slice

Purpose: prove the frontend can operate as a reconnectable daemon client.

Deliverables:

- renderer startup/cleanup shell;
- daemon discovery/autostart UI states;
- provider stack:
  - transport;
  - snapshot/replay;
  - normalized store;
  - event batching;
  - command/keymap;
  - route/layout;
- runtime list;
- active transcript view;
- composer with explicit mode indicator;
- controller/observer lease badge;
- acquire/release control actions;
- prompt/steer/follow-up/abort-takeover command dispatch;
- reconnect overlay/status;
- basic attention/error list placeholder;
- deterministic `testRender` fake-daemon tests.

Vertical slice layout:

```text
left rail: runtimes
main: transcript
right/overlay: attention/details placeholder
footer: composer + lease/mode status
```

Do not block v0 on full product polish. Do block v0 on correct ownership boundaries, input fencing, and reconnect behavior.

Exit criteria:

- frontend restart does not kill daemon runtimes;
- user can acquire lease and send input;
- observer mode is visibly read-only;
- reconnect preserves local route/selection where safe;
- fake-daemon UI tests cover core flow.

## Phase 7 — Persistence/reconnect/lost-runtime recovery

Purpose: make crash/restart semantics honest and useful.

Deliverables:

- persisted runtime summaries;
- persisted session-file registry;
- persisted lease audit/expiry state;
- persisted daemon events sufficient for diagnostics/projections;
- derived transcript index for session summary and entry lookup;
- daemon startup reconciliation:
  - previous live runtimes marked `lost`;
  - known session files remain listed;
  - reopen action can create new runtime from session file;
- frontend lost-runtime display and reopen affordance.

Exit criteria:

- kill daemon, restart daemon, frontend reconnects;
- old live runtimes show `lost`, not silently alive;
- session files remain discoverable;
- reopening from known session file creates a new runtime/generation record;
- no full transcript content is duplicated into SQLite by default.

## Phase 8 — v0 hardening and acceptance tests

Purpose: make the prototype dogfoodable.

Deliverables:

- protocol contract tests;
- runtime registry tests;
- lease race/stale-token tests;
- storage/session-file registry tests;
- reducer tests;
- OpenTUI fake-daemon UI tests;
- minimal real-renderer smoke tests;
- dummy-model E2E for prompt/reconnect/session persistence;
- docs updated with implementation findings.

Required scenarios:

1. Start daemon, create two runtimes, list both in TUI.
2. Attach as observer to runtime A and receive transcript events.
3. Acquire controller for runtime A and send `prompt`.
4. Attempt observer mutation and receive `lease_required`.
5. Attempt stale-generation mutation and receive `runtime_generation_mismatch`.
6. Restart TUI and reconnect to live daemon runtime.
7. Kill daemon and restart; prior runtimes show `lost`.
8. Reopen from persisted session file.
9. Large transcript fixture renders with acceptable measured behavior.
10. Terminal starts/exits without corrupting terminal mode.

Exit criteria:

- v0 acceptance checklist passes;
- major spike decisions are recorded;
- known risks have owners or explicit deferrals.

## Phase 9 — v0.5 brokered UI slice

Purpose: add structured extension UI only after core daemon/runtime/client loop is proven.

Deliverables:

- daemon-side `DaemonExtensionUiBroker` bound to runtime/session generation;
- request model from `07-extension-ui-broker-and-attention.md`;
- `notify` and `status` broadcast/projection;
- `confirm` modal round trip;
- `select` modal/list round trip;
- persisted attention queue for unresolved requests;
- safe unattended defaults;
- generation-aware cancellation;
- unsupported `ctx.ui.custom()` diagnostic attention item;
- fake-daemon and broker tests.

Exit criteria:

- frontend attach/detach does not rebind extensions;
- controller can answer `confirm`/`select`;
- observer can see but not answer controller-required requests;
- no-controller security-sensitive request defaults deny/cancel;
- stale generation response is rejected.

## Dependency graph

```text
protocol/types
  ├─ fake daemon tests
  ├─ daemon HTTP/WS shell
  └─ frontend reducers

store/discovery
  ├─ daemon runtime registry
  └─ session-file registry

runtime registry
  ├─ event fan-out/replay
  ├─ controller leases/input
  └─ lost-runtime recovery

frontend shell
  ├─ fake-daemon UI tests
  ├─ lease/input UX
  └─ reconnect/replay UX

brokered UI v0.5
  ├─ extension UI broker
  ├─ attention persistence
  └─ confirm/select UI
```

## v0 non-goals

- Full agent orchestration launch/control APIs.
- Full context/artifact preparation generation jobs.
- Graph-native transcript storage.
- Arbitrary third-party extension compatibility.
- Native Pi UI parity.
- Arbitrary daemon-provided Solid/OpenTUI components.
- Multi-machine remote daemon support.
- Perfect crash survival of live SDK runtime handles.

## v0 acceptance checklist

The implementation reaches v0 when all are true:

- [ ] Daemon discovery/auth uses app-owned `WORKBENCH_HOME` files.
- [ ] Local HTTP + WebSocket protocol passes contract tests.
- [ ] Daemon can create and own two live Pi runtimes concurrently.
- [ ] Runtime snapshots expose `runtimeId`, `runtimeGeneration`, `sessionId`, and `sessionFileId` distinctly.
- [ ] OpenTUI/Solid client lists runtimes and renders selected transcript projection.
- [ ] One controller lease per runtime is enforced; observers are read-only.
- [ ] Runtime input includes explicit mode and lease/generation fencing.
- [ ] `prompt`, `steer`, `follow-up`, and `abort-takeover` have explicit accepted/rejected behavior.
- [ ] Frontend restart reconnects without killing daemon-owned runtimes.
- [ ] Daemon restart marks prior live runtimes `lost` and preserves session-file registry.
- [ ] Session files remain Pi JSONL-readable.
- [ ] Daemon SQLite stores identity/lifecycle/links/projections without duplicating full transcript content by default.
- [ ] Fake-daemon OpenTUI tests cover bootstrap, lease, input, reconnect, and lost-runtime states.
- [ ] Minimal real-renderer smoke test verifies terminal cleanup.

## Risks and gates

| Risk | Gate |
|---|---|
| Pi SDK cannot support required multi-runtime shape in one process | Phase 0/3 spike must prove or force process-per-runtime redesign. |
| OpenTUI/Solid packaging is not viable in intended runtime | Phase 0 packaging spike before UI investment. |
| Transcript rendering is too slow | Phase 6/8 measurement before product polish. |
| Controller lease/input race bugs | Phase 5 tests before dogfood. |
| Replay semantics overbuilt or underbuilt | Phase 4 uses ring-buffer + snapshot fallback; revisit after measurement. |
| SQLite schema overreach slows v0 | Implement minimal canonical rows first; graph-ready edges where links exist. |
| UI broker scope creeps into arbitrary component compatibility | Keep brokered UI to v0.5 declarative request kinds. |
| Lost-runtime semantics disappoint users | Keep behavior honest in UI; consider process supervision after v0. |

## First implementation week suggestion

If starting immediately, do this narrow sequence:

1. Create prototype workspace/repo with protocol package and fake-daemon harness.
2. Add golden fixtures for bootstrap, runtime snapshot, lease, input accepted/rejected.
3. Build reducer tests before the real daemon.
4. Build daemon shell with health/bootstrap/auth and temp SQLite.
5. Prove two runtime records with fake runtime adapter, then swap in Pi SDK adapter.
6. Start OpenTUI shell only after fake daemon can drive the vertical slice.

This keeps the riskiest boundaries visible and avoids prematurely polishing UI around unstable daemon semantics.
