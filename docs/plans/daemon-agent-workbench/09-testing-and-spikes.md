# Testing and spikes

Draft status: substantive draft.

This document defines the proof spikes and deterministic test strategy required before implementation hardens.

The workbench has three especially risky surfaces:

1. daemon-owned live Pi runtimes and controller leases;
2. reconnectable HTTP/WebSocket protocol with replay/generation fencing;
3. OpenTUI/Solid frontend behavior under streaming, input, focus, and terminal lifecycle pressure.

The test strategy must prove these independently and together.

## Testing principles

1. **Prefer deterministic fakes before real models.** Use dummy/fake model providers and fake daemon transports for most tests.
2. **Separate protocol correctness from renderer correctness.** Reducers and event handling should be testable without OpenTUI.
3. **Test generation fencing everywhere.** Runtime/session replacement must not allow stale events or stale user intents.
4. **Exercise reconnect/replay as a normal path.** Treat duplicate events, overlapping replay, disconnects, and daemon restart as common cases.
5. **Measure transcript and stream behavior early.** Do not assume `scrollbox`, markdown, or Solid updates will scale without proof.
6. **Keep terminal lifecycle smoke tests small but real.** Deterministic `testRender` coverage is not enough to prove terminal cleanup.
7. **Make spikes produce decisions.** Each spike should end with documented acceptance/rejection, measurements, and design updates.

## Required early spikes

| # | Spike | Purpose | Output |
|---|---|---|---|
| 1 | Multiple `AgentSessionRuntime` objects in one daemon process | Prove daemon can own multiple live Pi sessions concurrently. | Minimal daemon prototype and lifecycle notes. |
| 2 | Session replacement and `runtimeGeneration` fencing | Prove stale events/intents are rejected after session switch/fork/reopen. | Protocol/reducer tests and lifecycle decision. |
| 3 | Stable extension UI broker binding | Prove frontend attach/detach does not rebind extensions. | Broker prototype with generation-aware cancellation. |
| 4 | OpenTUI/Solid packaging | Validate JSX import source, preload/runtime assumptions, test runner, distribution. | Tooling decision and minimal app/test. |
| 5 | Controlled textarea/composer | Prove submit/newline, paste, history, focus, disabled observer mode. | Composer component spike and keybinding decision. |
| 6 | Large transcript rendering | Measure realistic transcript sizes with markdown/code/diff/tool cards. | Performance numbers and rendering strategy. |
| 7 | High-rate delta batching | Compare direct store updates vs frame-batched reducer updates. | Batching policy and thresholds. |
| 8 | WebSocket snapshot/replay recovery | Prove reconnect with duplicate/overlapping events and daemon restart. | Fake-daemon protocol tests and UI state tests. |
| 9 | Brokered `confirm`/`select` round trip | Prove UI request routing, controller response, unattended default, cancellation. | End-to-end fake-daemon UI test. |
| 10 | Keymap/mode/dialog model | Prove command palette, modal dialogs, composer focus, escape/enter/tab ownership. | Central command/mode design. |
| 11 | Attention policy | Prove durable queue projection, focus/blur notifications, grouping, expiry. | Attention UI and daemon projection tests. |
| 12 | Renderer lifecycle smoke | Prove start/exit/crash cleanup for terminal modes, paste, mouse, cursor. | Real-renderer smoke suite. |

## Test layers

### 1. Protocol contract tests

Scope:

- HTTP endpoint request/response schemas;
- WebSocket envelope schemas;
- error codes;
- replay cursors;
- idempotency keys;
- runtime/generation fences;
- lease acquisition/renew/release/takeover;
- UI request/response lifecycle;
- attention item transitions.

Test approach:

- pure TypeScript schema fixtures;
- golden JSON examples from RFC docs;
- backwards/forwards compatibility checks for optional fields;
- invalid payload tests;
- stale generation/stale lease rejection tests.

Representative cases:

1. `POST /v0/runtimes/:id/prompt` rejects missing/expired lease.
2. `POST /v0/runtimes/:id/prompt` rejects stale `runtimeGeneration`.
3. WebSocket replay emits duplicate event already present in snapshot and reducer remains idempotent.
4. `ui.respond` rejects observer client for controller-required request.
5. Attention item transitions from `open` to `expired` when default action fires.

### 2. Daemon runtime tests

Scope:

- runtime creation;
- session creation/loading;
- extension bundle binding;
- multiple concurrent runtimes;
- runtime close/lost;
- session replacement;
- prompt/steer/follow-up/abort-takeover dispatch;
- event emission;
- lease fencing.

Test approach:

- prefer dummy model provider;
- use temporary `WORKBENCH_HOME`;
- use app-owned session directories;
- avoid real API keys;
- use fake/curated extensions for UI broker tests;
- assert persisted runtime/session records and emitted events.

Representative cases:

1. Start two runtimes in one daemon process and stream events independently.
2. Replace current session file and increment `runtimeGeneration`.
3. Late model/tool event from old generation is dropped or marked stale.
4. Frontend observer attach does not rebind extensions.
5. Daemon crash/restart marks prior live runtimes `lost` while session files remain recoverable.

### 3. Storage and migration tests

Scope:

- SQLite migrations;
- workspace/project identity;
- project aliases;
- session-file registry;
- Pi JSONL indexing;
- graph nodes/edges;
- attention persistence;
- blob storage;
- deletion/tombstone/retention behavior.

Test approach:

- migration tests from every supported schema version;
- fixture JSONL files with branches/tool calls/malformed entries;
- temporary filesystem roots;
- rebuild derived indexes and compare projections;
- ensure full transcript content is not copied into SQLite by default.

Representative cases:

1. Index external Pi JSONL in place without moving it.
2. Register daemon-created session under app-owned storage.
3. Project alias collision creates review/attention candidate instead of silent merge.
4. Derived transcript index rebuilds after file mtime/hash change.
5. Graph edge points to `sessionFileId + entryId`, never bare `entryId`.

### 4. Client reducer and store tests

Scope:

- snapshot ingestion;
- ordered event application;
- duplicate event idempotence;
- stale generation rejection;
- lease updates;
- attention projection;
- transcript delta coalescing;
- reconnect state machine.

Test approach:

- pure reducer tests with no OpenTUI;
- fake event fixtures;
- deterministic clocks;
- property-style tests where useful for duplicate/reorder behavior;
- snapshot/replay golden scenarios.

Representative cases:

1. Snapshot says runtime generation 3; replay includes generation 2 event; reducer ignores stale event.
2. Duplicate transcript delta does not duplicate text.
3. Controller lease expires and composer projection becomes disabled.
4. Attention item updates from `open` to `answered` and disappears from pending queue.
5. Daemon restart snapshot marks runtime lost and clears active lease display.

### 5. OpenTUI/Solid fake-daemon UI tests

Use OpenTUI/Solid `testRender`/`createTestRenderer` with a fake daemon transport.

Scope:

- app shell bootstrap;
- connection states;
- runtime/session switching;
- transcript append/sticky-bottom;
- composer enabled/disabled states;
- command palette;
- modal confirm/select;
- attention list/detail;
- reconnect/replay UI transitions.

Test approach:

- fake daemon object with snapshot, event stream, and method assertions;
- mocked keyboard/mouse/paste helpers;
- frame/span capture for visible assertions;
- semantic test ids/helpers where possible;
- visual snapshots only for layouts that matter.

Representative cases:

1. Initial snapshot renders two runtimes and selected transcript.
2. Observer client sees composer read-only and acquire-control action.
3. After lease acquisition event, composer accepts prompt and sends `prompt` intent.
4. Brokered `confirm` request opens modal; response includes lease and request id.
5. Reconnect overlay appears during disconnect and clears after snapshot/replay.

### 6. Input, paste, resize, and focus tests

Scope:

- composer text editing;
- bracketed paste;
- enter vs newline policy;
- history traversal;
- autocomplete/slash commands when present;
- escape handling across modes;
- resize/panel collapse;
- focus/blur notifications;
- mouse interactions if enabled.

Test approach:

- OpenTUI mock keyboard helpers;
- paste event helpers;
- resize simulation;
- mode-stack assertions;
- explicit command dispatch assertions.

Representative cases:

1. Bracketed paste inserts multiline text without submitting.
2. Submit key sends daemon intent only in controller mode.
3. Escape closes command palette before affecting composer.
4. Resize collapses inspector while preserving selected runtime and composer buffer.
5. Focus lost while high-severity attention opens triggers notification policy but not duplicate modal stack.

### 7. Stream and reconnect tests

Scope:

- high-rate assistant deltas;
- tool progress updates;
- disconnect mid-stream;
- overlapping replay after reconnect;
- daemon restart with lost runtimes;
- stale follow-up/abort commands;
- duplicate UI request events.

Test approach:

- fake daemon stream generator;
- controlled batch/frame clock;
- reducer assertions plus OpenTUI rendering assertions;
- measurements for event throughput and render cadence.

Representative cases:

1. 1,000 small deltas coalesce into bounded render updates.
2. Disconnect mid-message, replay overlaps last 100 deltas, final transcript is correct once.
3. Runtime generation increments during reconnect and stale composer send is rejected.
4. Duplicate `ui.request` event does not create duplicate attention item.
5. Tool progress updates repaint status without appending noisy transcript entries.

### 8. Performance and scale tests

Initial scenarios:

- 1,000 transcript entries;
- 10,000 transcript entries if feasible;
- long markdown message;
- large code block;
- large diff block;
- large collapsed tool output;
- streaming deltas at realistic and pathological rates;
- resize while transcript is large;
- reconnect replay with large local store.

Metrics:

- time to first render after snapshot;
- average and worst render frame time during stream;
- memory growth;
- input latency while streaming;
- scroll/sticky-bottom correctness;
- resize latency;
- event queue depth.

Thresholds should be set during the first performance spike and recorded in this document or implementation docs. Until measured, transcript performance is an open risk.

### 9. Real renderer smoke tests

Keep this layer small and non-flaky.

Scope:

- renderer starts;
- terminal mode enters/exits;
- cursor restored;
- mouse/paste modes restored;
- resize signal path works;
- process exits cleanly on normal quit;
- process exits cleanly after thrown app error;
- optional manual/CI-gated keyboard path.

These tests complement fake renderer tests. They should not become broad visual UI tests.

### 10. End-to-end dummy-model tests

Scope:

- daemon autostart;
- frontend connects;
- create runtime;
- acquire lease;
- send prompt;
- receive deterministic assistant/tool events;
- brokered confirm/select request;
- session file written under app-owned storage;
- frontend reconnects and recovers state.

Use dummy model and temporary app root. Do not depend on real providers by default.

## Fake daemon harness

The frontend test harness should expose:

```ts
type FakeDaemon = {
  snapshot(next: DaemonSnapshot): void;
  emit(event: DaemonEvent): void;
  disconnect(reason?: string): void;
  reconnect(snapshot?: DaemonSnapshot, replay?: DaemonEvent[]): void;
  expectCall(method: string, predicate?: (payload: unknown) => boolean): void;
  respond(method: string, response: unknown): void;
};
```

Required fake capabilities:

- runtime list and selected runtime;
- transcript events;
- lease state changes;
- attention/UI request lifecycle;
- daemon restart/lost runtime snapshot;
- protocol error injection;
- delayed responses/timeouts.

This keeps OpenTUI tests deterministic and avoids network flakiness.

## Fixtures

Create fixtures for:

- minimal snapshot;
- two-runtime snapshot;
- observer-only snapshot;
- active controller snapshot;
- lost runtime snapshot;
- small transcript;
- large transcript;
- high-rate delta stream;
- branch/fork transcript index;
- brokered confirm request;
- brokered select request;
- unsupported custom UI diagnostic;
- attention queue with mixed severities;
- project alias collision;
- malformed JSONL entry;
- protocol version mismatch.

Fixtures should be human-readable and reusable across daemon, reducer, and UI tests where possible.

## Spike decision records

Each spike should produce a short record with:

- date;
- owner;
- question;
- prototype path/commit;
- commands run;
- measurements;
- decision;
- follow-up changes to RFC docs;
- risks left open.

Suggested location:

```text
docs/plans/daemon-agent-workbench/spikes/
```

Do not bury spike outcomes only in chat transcripts.

## CI and command policy

For this repository, standard commands remain:

```bash
bun run typecheck
bun run test
```

Implementation should add narrower package-local commands for:

- daemon protocol tests;
- storage/migration tests;
- OpenTUI fake-renderer tests;
- real-renderer smoke tests, likely opt-in if flaky in CI;
- dummy-model E2E tests.

Real-model canaries should be opt-in only.

## v0 validation matrix

v0 is testable when the following can be proven:

| Capability | Required tests |
|---|---|
| Daemon autostart/connect | protocol + fake UI + smoke/E2E |
| Two daemon-owned runtimes | daemon runtime + dummy-model E2E |
| Runtime generation fencing | protocol + daemon + reducer |
| Controller lease | protocol + daemon + fake UI |
| Explicit input modes | protocol + daemon + fake UI + E2E |
| Transcript render | reducer + OpenTUI fake UI + performance spike |
| Reconnect/replay | protocol + reducer + fake UI |
| Attention queue | storage + reducer + fake UI |
| Brokered confirm/select | broker unit + protocol + fake UI |
| Session file persistence | storage + daemon + E2E |
| Terminal cleanup | real renderer smoke |

## Risks and open questions

| Risk/question | Mitigation |
|---|---|
| OpenTUI package/runtime assumptions fail outside Bun | Early packaging spike. |
| Large transcripts are too slow | Measure early; introduce stronger virtualization/collapse policies if needed. |
| High-rate streaming overwhelms Solid updates | Frame-batched reducers and coalescing. |
| Composer key semantics conflict with user expectations | Dedicated textarea/composer spike and configurable commands. |
| Focus/keymap behavior fragments across components | Central command/mode provider. |
| Reconnect/replay bugs create duplicate/stale UI state | Pure reducer tests plus fake-daemon replay tests. |
| Controller lease races cause unauthorized input | Protocol tests, daemon tests, UI gating tests. |
| Terminal smoke tests are flaky | Keep small, isolate from broad UI assertions, allow opt-in gating if needed. |
| Dummy model diverges from real provider behavior | Keep real-model canaries opt-in and narrow. |
