# PAM SQLite Backend Plan

Date: 2026-05-17

## Summary

SQLite is a good long-term storage direction for PAM, but it should not be treated as a blanket replacement for every file PAM writes. The right design is:

> SQLite as the indexed canonical metadata/projection store, files as hashable content artifacts, and Pi sessions as branch-aware interaction logs.

This plan follows the current PAM architecture rather than replacing it wholesale. PAM already has useful boundaries (`MeshStore`, `RuntimeRepo`, `RegistryRepo`, `GovernanceRepo`, `ServiceContext`, `PamExecutionLog`) that can support a backend migration in phases.

## Current storage model

PAM currently stores data in three main places.

### 1. Canonical mesh state

Implemented by `src/store.ts` as `MeshStore`.

Default path:

```text
~/.pi/agent/pam/state.json
```

This holds most runtime state:

- agents
- tasks
- runs
- invocations
- background invocations
- typed registry summaries
- typed agent revision metadata
- artifacts metadata
- relations
- attention items
- gate decisions
- annotations
- inquiries
- learning candidates/proposals

### 2. Append/evidence log

Default path:

```text
~/.pi/agent/pam/events.jsonl
```

Written via `MeshStore.record()`.

This is used as an audit/evidence stream. Durable kernel events can also be embedded into this log through `MeshStoreExecutionLog`, where mesh events have `eventType: "pam.execution.event"` and the durable event is stored in `outputs`.

Important caveat: `events.jsonl` is not currently sufficient to reconstruct all of `MeshState`. `src/core/storage/eventLog.ts` only replays part of the current schema. A migration must ingest `state.json` as a snapshot, not just replay events.

### 3. Pi-session durable execution events

Implemented by `PiSessionExecutionLog`.

This reads/writes `pam.*` custom entries in the active Pi session. It is important because it preserves Pi session branch semantics through session entry IDs, parent IDs, active branch reads, and all-branch reads.

SQLite must not erase this distinction. Either keep `PiSessionExecutionLog` as a separate branch-aware source, or mirror enough session metadata into SQLite to preserve branch behavior.

### 4. File artifacts

PAM also writes and references many files:

- invocation manifests: `invocations/manifests/*.json`
- replay inputs
- prompt snapshots
- agent revision source `.ts` files
- run/orchestration reports
- external artifacts by path/reference

These should generally remain files, with SQLite storing metadata, hashes, and indexes.

## Why SQLite fits PAM

PAM data is now database-shaped. Common operations want indexed lookup rather than full JSON/log scans:

- top N open attention items
- queue/running counts
- recent failures
- latest run/invocation by status
- refs for autocomplete
- manifests by run/task/agent/policy/revision
- relations by source/target
- policy decisions by run/task/invocation/policy
- object search over indexed summaries

Current JSON-backed operations often load `state.json`, scan objects in memory, read `events.jsonl`, scan manifest directories, or rebuild durable indexes repeatedly.

SQLite can make these operations direct indexed queries.

Example startup query:

```sql
select *
from attention_items
where status != 'resolved'
order by severity_rank desc, updated_at desc
limit 5;
```

This is the shape startup needs. Startup should not derive attention, inspect every object, or rebuild durable timelines.

## What SQLite should store

SQLite should store canonical metadata, indexed projections, and bounded raw JSON records where they are useful for compatibility, audit, replay, or schema evolution. It should not store large artifact bodies, report bodies, prompt snapshot text, or agent revision source code.

Recommended tables/categories:

- `schema_meta`
- `mesh_events`
- `pam_execution_events`
- `agents`
- `tasks`
- `runs`
- `invocations`
- `background_invocations`
- `agent_messages`
- `typed_registry_agents`
- `typed_agent_revisions`
- `typed_registry_prompts`
- `typed_registry_policies`
- `artifacts`
- `attachments`
- `relations`
- `attention_items`
- `gate_decisions`
- `annotations`
- `inquiries`
- `learning_candidates`
- `learning_proposals`
- `manifest_index`
- `completion_refs`
- optional FTS/search tables for object summaries

Many rows should include a raw JSON column for forward compatibility, plus indexed columns for frequently queried fields. The current implementation directly indexes a subset of these categories; categories that are not yet first-class SQLite tables remain available through the canonical `state_snapshots.raw_json` compatibility snapshot until they are promoted to indexed tables.

## What should remain as files

Do not force all content into SQLite.

Keep these as files, with SQLite metadata and hash refs:

- invocation manifest JSON
- replay input JSON
- prompt snapshots
- agent revision source `.ts`
- reports
- linked external artifacts

Reasons:

- Files are easy to inspect and diff.
- Existing manifest/replay APIs expect paths and hashes.
- Agent revision sources are trusted local code and should remain importable files.
- Large artifacts and reports should not bloat the database.
- Hashable files are good audit evidence.

## What SQLite will not fix by itself

SQLite will not automatically fix slow startup if the code keeps doing expensive work at startup.

The current slow path is behavioral:

```text
refreshPamUi()
  -> attentionProjectionService()
  -> deriveAttentionItems()
  -> listPamObjects("attentionItem")
  -> inspect every attention item
  -> read logs repeatedly
```

Even on SQLite, this pattern is wrong for startup.

The long-term rule should be:

- Startup reads cached/indexed projections only.
- Expensive derivation runs only on explicit commands or background maintenance.
- Object inspection, topology, timeline, and lineage remain on-demand.

## Startup policy

Startup should be cheap and read-only.

Allowed on startup:

- set status to `PAM: loading…`
- read status counts from indexed/cached tables
- read top open attention items from indexed/cache tables
- refresh completion refs from indexed/cache tables, ideally in background

Avoid on startup:

- deriving attention
- writing attention events
- scanning all manifests
- inspecting all objects
- reading/rebuilding all durable event indexes
- appending Pi session custom entries for passive UI refresh

## Proposed architecture

### Concurrency coordination decision: Option B

PAM should use **Option B: a single PAM executor / queue owner** as the long-term concurrency model.

SQLite is still the right long-term metadata/projection backend, but concurrency ownership should not be implemented as many independent detached writers racing on the store. The executor should own:

- background invocation queueing
- scheduling and concurrency limits
- status/result reconciliation
- await/interrupt/resume coordination
- durable write coordination
- child process/session lifecycle bookkeeping

The executor must preserve a hard session invariant:

> Every spawned agent/subagent invocation must create, reuse, or bind to a normal Pi session with stable `AgentSessionRef` metadata.

The executor owns concurrency, not conversation identity. Users must be able to inspect a spawned agent, attach to or resume its Pi session, and continue that same session for follow-up work if the output is insufficient.

Recommended sequencing:

1. Implement the single executor/queue-owner contract while the JSON store remains active.
2. Add JSON interprocess locking or strict single-writer discipline as a bridge.
3. Move the executor's canonical metadata/projection writes to SQLite once the storage backend is ready.

### Storage backend interface

Introduce a backend interface under `src/core/storage`, while keeping the public `MeshStore` shape stable initially.

Sketch:

```ts
interface PamStoreBackend {
  init(): Promise<void>;
  loadState(): Promise<MeshState>;
  saveState(state: MeshState): Promise<void>;
  updateState<T>(label: string, fn: (state: MeshState) => Promise<T> | T): Promise<T>;
  appendMeshEvent(event: MeshEvent): Promise<void>;
  readMeshEvents(filter?: MeshEventFilter): Promise<MeshEvent[]>;

  getStatusSnapshot(): Promise<StatusSnapshot>;
  listAttentionItems(options: { includeResolved?: boolean; limit?: number }): Promise<AttentionItem[]>;
  listCompletionRefs(options?: CompletionRefOptions): Promise<CompletionRef[]>;
}
```

Then provide:

- `JsonMeshStoreBackend` for current JSON/JSONL behavior
- `SqliteMeshStoreBackend` for the new backend

`MeshStore` can become a compatibility facade that delegates to a backend.

### Execution log backend

Add a SQLite-backed `PamExecutionLog` implementation:

```ts
class SqlitePamExecutionLog implements PamExecutionLog {
  append(...): Promise<PamExecutionEntryRef>;
  read(filter?: PamExecutionEventFilter): Promise<PamExecutionEvent[]>;
}
```

Keep `PiSessionExecutionLog` for active session branch events. Do not merge it away without preserving branch semantics.

### Projection tables

Maintain projection tables incrementally where possible:

- attention item cache
- durable program/node/checkpoint/budget/context/observation indexes
- relation indexes
- completion refs
- manifest indexes

This avoids rebuilding indexes from raw events for routine UI/status operations.

## Migration plan

### Phase 1: storage interface, no behavior change

- Add storage backend interface.
- Implement JSON backend using the existing `MeshStore` logic.
- Keep public `MeshStore` API stable.
- Keep all tests passing.

### Phase 2: cheap startup projections

Before or alongside SQLite, change startup to use cached/indexed reads only.

- Add a cheap `statusSnapshot` repository method.
- Add a cheap `listCachedAttentionItems({ limit })` method.
- Make `refreshPamUi()` support cheap mode for startup.
- Keep full `attentionProjectionService()` for explicit `/pam attention` and `/pam dashboard` refreshes.

This addresses the current startup bug independently of SQLite.

### Phase 3: SQLite backend as opt-in

- Add `SqliteMeshStoreBackend`.
- Gate with env/config, for example:

```text
PAM_STORE_BACKEND=sqlite
PAM_SQLITE_PATH=~/.pi/agent/pam/pam.sqlite
```

- Keep JSON backend as default initially.
- Add smoke tests for both backends.

Implementation status: complete as an initial opt-in backend. The backend currently stores a canonical `state_snapshots.raw_json` compatibility snapshot plus indexed projection tables for high-value runtime lookups, including runs, tasks, invocations, background invocations, attention items, completion refs, and mesh events. It uses optional runtime SQLite support (`node:sqlite` when available, otherwise `bun:sqlite`) and JSON remains the default. Not every recommended category is currently represented as a separate SQLite table.

### Phase 4: migrator

Add a command/tool to migrate existing stores.

Input sources:

- `state.json`
- `events.jsonl`
- invocation manifest directory
- replay input directory
- prompt snapshot directory
- agent revision metadata/source directory
- reports/artifacts metadata

Important: ingest `state.json` as a snapshot because event replay is incomplete today.

Migration should:

- create SQLite schema
- import state objects into tables
- import mesh events into `mesh_events`
- extract durable execution events into `pam_execution_events`
- index manifests/replay inputs by path/hash/id
- preserve file paths and sha256s
- write a migration event/report with counts and warnings
- be idempotent where practical

Implementation status: complete for opt-in migration. The migrator imports `state.json`, `events.jsonl`, embedded durable `pam.execution.event` outputs, manifest indexes, replay inputs, prompt snapshots, agent revision source metadata, and artifact/attachment file metadata. Migration verification/reporting and `--dry-run` are implemented, including bounded per-category indexed/skipped/malformed source counters and path-based warnings. SQLite stores raw JSON for state snapshots, mesh events, durable execution events, manifests, and replay inputs for compatibility and audit/replay, while large artifact/report/source bodies remain file-backed. Prompt snapshot bodies and agent revision `.ts` source bodies remain on disk; SQLite stores paths, hashes, sizes, and indexed metadata for them.

### Phase 5: SQLite default after confidence

Deferred until production confidence is sufficient. JSON remains the default backend and SQLite remains opt-in:

- make SQLite the default metadata backend
- keep JSON export/import for audit/debugging
- keep old JSON store readable through explicit compatibility/migration commands

## Query/index priorities

High-value indexes:

```sql
create index idx_runs_status_updated on runs(status, updated_at desc);
create index idx_tasks_run_status_updated on tasks(run_id, status, updated_at desc);
create index idx_invocations_run_status_updated on invocations(run_id, status, updated_at desc);
create index idx_invocations_task on invocations(task_id);
create index idx_attention_status_severity_updated on attention_items(status, severity_rank desc, updated_at desc);
create index idx_relations_from on relations(from_type, from_id);
create index idx_relations_to on relations(to_type, to_id);
create index idx_gate_run_task_invocation on gate_decisions(run_id, task_id, invocation_id);
create index idx_manifest_run_task_agent on manifest_index(run_id, task_id, agent_id);
create index idx_manifest_policy_revision on manifest_index(policy_id, revision_id);
create index idx_execution_event_type_time on pam_execution_events(event_type, timestamp);
create index idx_execution_program_node on pam_execution_events(program_run_id, node_run_id);
```

## Risks and constraints

### Node/Bun SQLite support

PAM runs as a Pi TypeScript extension under Node tooling. Avoid assuming `bun:sqlite` is available.

Options:

- `better-sqlite3`: simple and fast, but native dependency
- `sqlite3`: async native dependency
- `node:sqlite`: attractive but Node-version-dependent
- optional SQLite backend with JSON fallback

Recommendation: start optional. Do not make native SQLite dependency mandatory until install/runtime friction is understood.

### Branch semantics

Pi session custom entries encode branch-specific durable events. SQLite can store session/entry/parent metadata, but active-branch filtering still needs a known active branch entry set or session manager integration.

Do not flatten Pi-session durable events into global unbranched state unless the semantics are intentionally changed.

### Event replay incompleteness

Current `events.jsonl` replay does not reconstruct all state. Migration must import `state.json` directly.

Long term, SQLite can improve this by making mutations write both canonical rows and event rows transactionally.

### Large/raw data

Avoid storing large raw artifact bodies in SQLite. Store paths, hashes, sizes, MIME types, policy decisions, and excerpts only when explicitly needed.

## Recommended near-term work

1. Keep the already-applied startup backgrounding fix.
2. Add cheap cached startup read path so background refresh does not cause UI jank.
3. Implement the Option B single PAM executor / queue-owner contract for background invocations.
4. Preserve one normal Pi session per spawned agent/subagent invocation through stable `AgentSessionRef` metadata.
5. Add JSON interprocess locking or strict single-writer discipline as a bridge while SQLite is deferred.
6. Add storage backend interface around `MeshStore` without changing behavior.
7. Prototype SQLite for status/attention/completion refs first.
8. Add migration/report tooling after the schema stabilizes.

## Implementation progress

### 2026-05-17: Phase 1 storage backend seam started

Completed:

- Added `PamStoreBackend` in `src/core/storage/backend.ts`.
- Added `JsonMeshStoreBackend` in `src/core/storage/jsonBackend.ts` using the current JSON/JSONL behavior.
- Refactored `MeshStore` into a compatibility facade that delegates to a backend while keeping existing public methods stable.
- Added initial cheap projection methods to the backend seam:
  - `getStatusSnapshot()`
  - `listAttentionItems()`
  - `listCompletionRefs()`
  - `readMeshEvents()`
- Verified behavior with the full test suite: `bun test test` passed with 186 tests.

Notes:

- SQLite is not introduced yet; JSON remains the default backend.
- This is intentionally additive and prepares for Phase 2/3 without changing callers.
- Next implementation target: route startup UI refresh through cheap cached reads rather than full attention derivation.

### 2026-05-17: Phase 2 cheap startup attention path started

Completed:

- Added `cachedAttentionProjectionService()` that reads cached attention rows through the storage backend and does not call `deriveAttentionItems()`.
- Added `refreshPamUi(..., { cheap: true })` mode for passive/startup UI refresh.
- Changed startup refresh scheduling to use cheap mode first and refresh completion refs asynchronously without blocking the startup attention paint.
- Kept the full `attentionProjectionService()` path for explicit attention/dashboard commands.
- Verified targeted tests: `bun test test/attention.test.ts test/public-surface.test.ts test/completions.test.ts`.
- Verified full suite after the change: `bun test test` passed with 186 tests.

### 2026-05-17: JSON single-writer bridge started

Completed:

- Added a simple interprocess `state.lock` around `JsonMeshStoreBackend.updateState()`.
- Kept the existing in-process update queue, with the file lock covering the read-modify-write section for cross-process writers.
- Added a 30s timeout so lock waits fail clearly instead of hanging indefinitely.
- Verified targeted tests: `bun test test/store.test.ts`.

### 2026-05-17: Phase 3 opt-in SQLite backend implemented

Completed:

- Added `SqliteMeshStoreBackend` in `src/core/storage/sqliteBackend.ts`.
- Added env-gated backend selection in `MeshStore`:
  - `PAM_STORE_BACKEND=sqlite`
  - `PAM_SQLITE_PATH=/path/to/pam.sqlite` optional override
- Kept JSON as the default backend.
- Added SQLite schema initialization for snapshot, event, runtime projection, attention, and completion-ref tables.
- Added projection indexes for status, attention severity/status, and mesh event type/time.
- Implemented snapshot-backed `loadState()`, `saveState()`, `updateState()`, `appendMeshEvent()`, `readMeshEvents()`, `getStatusSnapshot()`, `listAttentionItems()`, and `listCompletionRefs()`.
- Added an optional `importJsonStoreIfEmpty()` helper as a small bridge toward Phase 4 migration tooling.
- Added a smoke test that exercises SQLite projections when runtime SQLite support exists and skips only when no supported SQLite runtime is present.
- Verified targeted tests: `bun test test/store.test.ts`.

### 2026-05-17: Phase 4 migrator started

Completed:

- Added `migrateJsonStoreToSqlite()` in `src/core/storage/sqliteMigration.ts`.
- Added CLI command: `sqlite migrate --store <dir> --sqlite-path <path> --out-dir <dir>`.
- Migrator imports the JSON state snapshot into SQLite projection tables through `SqliteMeshStoreBackend.saveState()`.
- Migrator imports `events.jsonl` into SQLite `mesh_events`, skipping malformed lines with warnings.
- Migrator counts manifest files and writes a bounded JSON migration report with counts, warnings, source paths, report path, and SHA-256.
- Added migration smoke test covering state/event import and report creation.
- Verified targeted tests: `bun test test/store.test.ts`.

### 2026-05-17: SQLite execution event index added

Completed:

- Added `pam_execution_events` schema and indexes to `SqliteMeshStoreBackend`.
- Added append/read/import helpers for durable `PamExecutionEvent` rows, indexed by event type/time and program/node IDs.
- Added `SqlitePamExecutionLog` under `src/kernel/execution-log/sqliteLog.ts` and exported it from the kernel execution-log barrel.
- Extended migration to extract embedded durable execution events from mesh events with `eventType: "pam.execution.event"`.
- Extended smoke tests to cover SQLite execution-log append/read and migration import.
- Verified targeted tests: `bun test test/execution-log.test.ts test/store.test.ts`.

### 2026-05-17: Manifest index and migration verification added

Completed:

- Added `manifest_index` schema and run/task/agent plus policy/revision indexes to `SqliteMeshStoreBackend`.
- Added `indexManifest()` and indexed-count helpers for migration verification.
- Extended migration to parse `invocations/manifests/*.json`, preserve path and SHA-256, and upsert manifest metadata.
- Added `sqlite migrate --verify`, which compares source counts to SQLite indexed counts where corresponding tables exist.
- Extended migration smoke test to cover manifest indexing and verification.
- Verified targeted tests: `bun test test/store.test.ts`.

### 2026-05-17: Remaining SQLite migration indexes added

Completed:

- Added `replay_input_index`, `prompt_snapshot_index`, `agent_revision_source_index`, and `artifact_file_index` tables.
- Extended the migrator to scan replay inputs, prompt snapshots, agent revision metadata/source files, and state artifact/attachment metadata without storing large file/source bodies in SQLite.
- Added indexed counts for the new categories and included them in verification/reporting.
- Added `sqlite migrate --dry-run`, which parses/counts sources and can write a report without creating or modifying the SQLite database.
- Routed status snapshot status-by-count fields through backend projection counts.
- Added minimal `schema_meta` schema version stamping for additive SQLite schema discipline.
- Verified targeted tests: `bun test test/store.test.ts` and dashboard/status-adjacent tests.

Remaining limitations:

- JSON remains the default backend; SQLite remains opt-in until production confidence is sufficient.
- Phase 5, making SQLite the default metadata backend, remains deferred until production confidence is sufficient.
- Pi session logs remain the branch-aware execution source; SQLite indexing does not flatten or replace session branch semantics.
- SQLite stores canonical metadata, indexed projections, and bounded raw JSON compatibility records; large artifact/report/source bodies remain file-backed.
- Some recommended future tables — typed registry records, relations, gate decisions, annotations, inquiries, and learning records — are not yet separately indexed in SQLite and currently remain inside the canonical state snapshot.
- Report discovery is limited to metadata already linked in state/artifacts; migration does not crawl arbitrary report directories, and arbitrary large report bodies are intentionally not imported.
- A safe SQLite ops PAM tool for migration status/verify remains deferred; migration remains an explicit CLI command for now.

## Final position

SQLite is the right long-term backend for PAM metadata and projections. The migration should preserve PAM’s existing design intent:

- typed durable runtime records
- invocation manifests as execution witnesses
- auditable event history
- branch-aware Pi session execution events
- files as inspectable content artifacts
- cheap UI projections for startup and dashboard surfaces
- single executor / queue-owner concurrency semantics
- one normal Pi session per spawned agent/subagent invocation or durable agent binding

The winning design is not “put everything in SQLite.” It is indexed SQLite metadata plus file-backed artifacts, branch-aware session logs, and a single PAM executor that coordinates concurrency without erasing per-agent Pi sessions.
