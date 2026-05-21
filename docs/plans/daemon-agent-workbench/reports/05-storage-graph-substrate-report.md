# 05 — Storage / graph substrate research report

## Executive summary

Recommended v0 storage stance:

- **Pi JSONL remains canonical for transcript content and Pi tree semantics.** Do not copy full message content into daemon tables as a second transcript source of truth in v0.
- **Daemon SQLite is canonical for daemon-owned identity, lifecycle, links, leases, projects/workspaces, service objects, projections, and graph edges.** It should store pointers to Pi JSONL plus derived summaries/indexes.
- **Use explicit `projectId` and `workspaceId`; never infer identity solely from cwd, git root, or remote URL.** Paths/remotes/worktree families are aliases with confidence/provenance, not primary keys.
- **Adopt a graph-shaped schema immediately, even if SQLite backs it.** Store typed nodes/edges and domain tables from day one so the system can migrate from Pi JSONL to graph-native transcripts without rethinking identity.
- **Do not let current shared/PAM stores become the new daemon database unchanged.** `shared/pi/session-index` is intentionally rebuildable/non-authoritative. PAM storage is useful domain prior art but currently mixes snapshots, JSONL events, projection tables, and sidecar files.

The most important design correction: **“sidecar metadata separate from Pi JSONL” must not mean “stringly labels beside opaque session files forever.”** v0 can sidecar transcripts, but all durable relationships should already be represented as typed graph nodes/edges with versioned events and stable IDs.

---

## 1. What should daemon store canonically?

### Canonical in daemon store for v0

The daemon should be authoritative for data it creates and controls:

1. **Daemon/process metadata**
   - `daemonId`, protocol/schema versions, store path, started/heartbeat timestamps.
   - Client discovery token metadata should stay in private files; store only safe references/audit metadata.

2. **Workspace and project identity**
   - `workspaceId`: user/workbench scope, usually a collection of projects/sessions/jobs.
   - `projectId`: explicit durable project identity independent of path aliases.
   - Project aliases: path, git root, canonical remote, worktree family.
   - Workspace/project settings and retention/privacy policy.

3. **Runtime identity and lifecycle**
   - `runtimeId`: daemon-owned live `AgentSessionRuntime` handle identity.
   - `runtimeGeneration`: increments on session replacement.
   - Current `sessionId`, `sessionFile`, cwd, profile/bundle id, live status, last heartbeat.
   - Lost/crashed runtime records after daemon restart.

4. **Controller/observer leases**
   - Controller lease owner, generation, TTL, renewals, takeover/abort audit.
   - Observer client attachments and last-seen cursors.

5. **Session file registry and links**
   - Canonical `realSessionFile`, user-visible/original path, Pi `sessionId`, cwd, parentSession.
   - Derived metadata: session name, first user message excerpt, entry count, modified time, leaf/current entry if known.
   - Daemon links: session belongs to project/workspace, forked/cloned/from handoff, used by PAM invocation, prompt artifact inserted/previewed, etc.

6. **Graph nodes/edges and durable events**
   - Nodes for sessions, runtimes, projects, PAM objects, Prompt Workbench artifacts, attention, jobs.
   - Edges for containment, caused-by, produced/consumed, forked-from, inserted-into, governed-by.
   - Append-only daemon event log for auditable mutations and replayable projections.

7. **Service objects**
   - PAM: agents, runs, tasks, invocations, manifests, policies, flows, attention/projections.
   - Prompt Workbench: preparations, generation jobs, prompt artifacts, exports, feedback.
   - These should be service-owned rows/objects, not Pi custom entries as the source of truth.

8. **Indexes/projections**
   - Session summaries, runtime summaries, attention queue, jobs panel, graph adjacency, object timelines.
   - These can be rebuilt from canonical domain rows/events where possible.

### Not canonical in daemon store for v0

- Full Pi transcript messages/content blocks, unless cached as derived snapshots for performance.
- Pi’s active branch/tree semantics beyond derived read-models from JSONL.
- Arbitrary extension UI component state.
- Native Pi resource discovery cache if bundle/profile loading remains Pi SDK-owned.

---

## 2. What remains in Pi JSONL?

For MVP, Pi JSONL remains canonical for:

- session header: Pi `sessionId`, cwd, timestamp, parentSession;
- message entries: user/assistant/toolResult/bash/custom messages;
- Pi session tree: `id`/`parentId` entry graph, active leaf behavior when loaded by `SessionManager`;
- model/thinking changes;
- compaction and branch summary entries;
- Pi labels/session_info;
- extension `custom` entries written by curated adapters, if any.

Daemon rules:

- Treat JSONL files as append/read Pi artifacts, not as daemon database tables.
- Store backlinks/compact breadcrumbs in Pi `custom` entries only for compatibility/debuggability, never as the primary service store.
- Parse JSONL into derived indexes with version/provenance: `indexedAt`, parser version, byte ranges, warnings, truncation flags.
- Do not persist daemon-only state by mutating transcript content.

---

## 3. Identity model

Use distinct IDs; avoid overloading Pi `sessionId`.

| ID | Owner | Stability | Meaning |
|---|---|---|---|
| `daemonId` | daemon | process/install scoped | Current daemon instance identity. |
| `workspaceId` | daemon | durable | User workbench scope; may contain multiple projects. |
| `projectId` | daemon/user | durable | Explicit project identity; survives path/remotes changing. |
| `runtimeId` | daemon | live-record durable | Live `AgentSessionRuntime` handle; stable across session replacement until closed/lost. |
| `runtimeGeneration` | daemon | monotonically increments | Fences current session binding inside a runtime. |
| `sessionId` | Pi JSONL | per session file | Pi header UUID. Not a live runtime. |
| `sessionFileId` | daemon | durable | Daemon row id for a file path / realpath identity. |
| `entryId` | Pi JSONL | per file | Pi entry id, only unique within a session file. |
| `leaseId` | daemon | TTL scoped | Controller lease token. |
| `clientId` / `connectionId` | daemon/client | client/connection scoped | Frontend identity and WebSocket connection. |

Recommendation: use ULID-like sortable IDs for daemon-created entities (`ws_`, `proj_`, `rt_`, `sf_`, `node_`, `edge_`, `lease_`) and store external IDs separately.

---

## 4. Proposed MVP store schema

SQLite is the best v0 backing store: transactional enough, easy to ship locally, good indexes, and already used by PAM. But use it as a graph-shaped/object/event store, not as a pile of JSON blobs.

### Core metadata

```sql
schema_meta(
  key text primary key,
  value text not null
)

daemon_events(
  event_id text primary key,
  event_type text not null,
  timestamp text not null,
  workspace_id text,
  project_id text,
  runtime_id text,
  causality_id text,
  actor_json text,
  payload_json text not null
)
```

### Workspaces/projects/aliases

```sql
workspaces(
  workspace_id text primary key,
  display_name text,
  root_path text,
  created_at text not null,
  updated_at text not null,
  settings_json text
)

projects(
  project_id text primary key,
  workspace_id text not null,
  display_name text,
  primary_cwd text,
  trust_level text,
  created_at text not null,
  updated_at text not null,
  metadata_json text,
  foreign key(workspace_id) references workspaces(workspace_id)
)

project_aliases(
  alias_id text primary key,
  project_id text not null,
  alias_type text not null,       -- path | git-root | canonical-remote | worktree-family | user
  alias_value text not null,
  normalized_value text not null,
  confidence text not null,       -- explicit | inferred | weak | stale
  source text,
  first_seen_at text not null,
  last_seen_at text not null,
  metadata_json text,
  unique(alias_type, normalized_value, project_id),
  foreign key(project_id) references projects(project_id)
)
```

Important: `unique(alias_type, normalized_value)` should **not** be globally unique unless the product intentionally forbids alias collisions. Alias collisions should create reviewable candidates, not silent project merges.

### Runtimes/sessions/leases

```sql
runtimes(
  runtime_id text primary key,
  workspace_id text not null,
  project_id text,
  status text not null,            -- starting | idle | streaming | queued | closed | lost | failed
  generation integer not null,
  cwd text not null,
  agent_dir text,
  bundle_profile_id text,
  bundle_version text,
  current_session_file_id text,
  current_session_id text,
  current_leaf_entry_id text,
  created_at text not null,
  updated_at text not null,
  last_heartbeat_at text,
  lost_at text,
  metadata_json text
)

session_files(
  session_file_id text primary key,
  session_id text,
  workspace_id text,
  project_id text,
  runtime_id text,
  session_file text not null,
  real_session_file text not null,
  session_dir text not null,
  origin text not null,             -- daemon-created | imported-default-pi | external | legacy
  cwd text,
  parent_session_file text,
  parent_session_id text,
  created_at text,
  modified_at text not null,
  size_bytes integer not null default 0,
  indexed_at text,
  parser_version text,
  status text not null,             -- present | missing | unreadable | malformed
  session_name text,
  first_user_message text,
  entry_count integer,
  active_leaf_entry_id text,
  warnings_json text,
  unique(real_session_file)
)

runtime_session_generations(
  runtime_id text not null,
  generation integer not null,
  session_file_id text,
  session_id text,
  selected_at text not null,
  reason text,                      -- startup | new | switch | fork | clone | import
  previous_session_file_id text,
  metadata_json text,
  primary key(runtime_id, generation)
)

controller_leases(
  lease_id text primary key,
  runtime_id text not null,
  runtime_generation integer not null,
  client_id text not null,
  connection_id text,
  status text not null,             -- active | released | expired | revoked | taken_over
  acquired_at text not null,
  renewed_at text not null,
  expires_at text not null,
  lease_generation integer not null,
  mode text,
  metadata_json text
)
```

### Graph substrate

```sql
graph_nodes(
  node_id text primary key,
  node_type text not null,
  workspace_id text,
  project_id text,
  external_type text,
  external_id text,
  title text,
  status text,
  created_at text not null,
  updated_at text not null,
  summary text,
  properties_json text,
  unique(node_type, external_type, external_id)
)

graph_edges(
  edge_id text primary key,
  from_node_id text not null,
  to_node_id text not null,
  edge_type text not null,
  workspace_id text,
  project_id text,
  created_at text not null,
  created_by_event_id text,
  confidence text,
  properties_json text,
  unique(from_node_id, to_node_id, edge_type, coalesce(created_by_event_id, '')),
  foreign key(from_node_id) references graph_nodes(node_id),
  foreign key(to_node_id) references graph_nodes(node_id)
)
```

Domain tables should reference graph node IDs where useful, but do not force every hot query through graph joins.

### Service projections

For v0, either embed PAM/Prompt Workbench service tables in the same SQLite database with namespaces or keep service-owned SQLite files linked by graph nodes. The integrated daemon product is simpler if one daemon store owns top-level IDs and indexes; service-specific large blobs can live in content-addressed files.

Minimum tables:

```sql
attention_items(item_id primary key, workspace_id, project_id, severity, status, kind, title, summary, object_refs_json, created_at, updated_at, dedupe_key)

jobs(job_id primary key, service, workspace_id, project_id, status, title, started_at, updated_at, completed_at, object_ref_json, result_ref, error)

artifact_blobs(blob_id primary key, sha256 unique, mime_type, size_bytes, path, created_at)
```

PAM and Prompt Workbench can then add service-specific tables (`pam_runs`, `pam_invocations`, `prompt_artifacts`, etc.) or use their own stores while registering graph nodes/edges centrally.

---

## 5. Session file organization strategy

### Recommendation for daemon-created sessions

Use daemon-controlled session roots, not Pi’s path-derived default directories:

```text
~/.pi/agent/session-daemon/
  daemon.sqlite
  blobs/
  workspaces/
    <workspaceId>/
      projects/
        <projectId>/
          sessions/
            <pi-created-name>.jsonl
```

Create sessions with `SessionManager.create(cwd, sessionDir)` and open with explicit paths. This avoids relying on Pi’s default `~/.pi/agent/sessions/--<path>--/` naming, which encodes cwd paths and is awkward for explicit project identity.

### Imported/existing sessions

- Index existing Pi default sessions as `origin = imported-default-pi`.
- Do not move them automatically.
- If the daemon “adopts” one, either keep the original path and record it or create a new daemon-owned fork/clone with a link edge.

### Why not symlink everything into a project tree?

Symlinks create realpath ambiguity and security footguns. The current shared scanner already warns/refuses symlink scan roots unless explicitly allowed. Store realpaths and aliases instead.

### File naming

Let Pi’s `SessionManager` produce valid filenames unless there is a public API to set exact file names. The daemon should not depend on filename containing `sessionId`; it should read the JSONL header and store the mapping.

---

## 6. Project/workspace linking strategy

### Principle

`projectId` is explicit and stable. Aliases help discovery but do not define identity alone.

### Alias types

1. **path**
   - Raw cwd/path and normalized realpath.
   - Multiple path aliases are normal for moved repos, symlinks, and subdirectories.

2. **git-root**
   - `git rev-parse --show-toplevel` realpath where available.
   - For Jujutsu workspaces, still record underlying git root if present; also consider a future `jj-workspace` alias.

3. **canonical-remote**
   - Normalize remote URLs by removing credentials, lowercasing host, stripping `.git`, normalizing SSH/HTTPS forms where unambiguous.
   - Store remote name and raw URL in metadata.
   - Treat as a hint, not unique truth: forks, mirrors, renamed origins, and multiple remotes break simple assumptions.

4. **worktree-family**
   - For Git, use `git rev-parse --git-common-dir` realpath plus repository identifier when possible.
   - Store linked worktrees as path aliases under the same candidate family only after explicit project association or review.

5. **user/explicit**
   - User-created aliases should have highest confidence.

### Merge policy

- Auto-link new cwd to an existing project only on strong match: exact explicit project marker or exact known realpath/git root.
- Remote-only or worktree-family-only matches should propose candidates, not auto-merge.
- On alias conflict, create an attention item: “Project alias collision,” with candidate projects.

### Project marker file?

Strongly consider a daemon marker file under a project-local metadata directory only when user opts in, e.g. `.pi/project.json` containing `projectId`. But do not require it; some projects should remain unmodified.

---

## 7. Indexing strategy

### Required v0 indexes

```sql
create index idx_project_alias_lookup on project_aliases(alias_type, normalized_value);
create index idx_projects_workspace_updated on projects(workspace_id, updated_at desc);

create index idx_runtimes_workspace_status on runtimes(workspace_id, status, updated_at desc);
create index idx_runtimes_project_status on runtimes(project_id, status, updated_at desc);
create index idx_runtimes_session on runtimes(current_session_id);

create unique index idx_session_files_realpath on session_files(real_session_file);
create index idx_session_files_session_id on session_files(session_id);
create index idx_session_files_project_modified on session_files(project_id, modified_at desc);
create index idx_session_files_cwd_modified on session_files(cwd, modified_at desc);
create index idx_session_files_parent on session_files(parent_session_id, parent_session_file);

create index idx_leases_runtime_active on controller_leases(runtime_id, status, expires_at);

create index idx_graph_nodes_type_workspace on graph_nodes(node_type, workspace_id, updated_at desc);
create index idx_graph_nodes_external on graph_nodes(external_type, external_id);
create index idx_graph_edges_from_type on graph_edges(from_node_id, edge_type);
create index idx_graph_edges_to_type on graph_edges(to_node_id, edge_type);
create index idx_graph_edges_workspace_type on graph_edges(workspace_id, edge_type, created_at desc);

create index idx_daemon_events_runtime_time on daemon_events(runtime_id, timestamp);
create index idx_daemon_events_workspace_type_time on daemon_events(workspace_id, event_type, timestamp);
```

### Transcript event indexing

In v0, parse enough of JSONL to support lists and attach snapshots:

- header fields;
- entry ids/parent ids for tree shape if cheap;
- latest session_info name;
- first user message excerpt;
- current or last leaf if discoverable;
- count and modified time;
- warnings/truncation.

Do not parse/store all message text by default. Add optional FTS later for local transcript search with explicit privacy settings.

### Event stream replay

The live daemon should maintain per-runtime event sequence ring buffers in memory and optionally persist normalized event envelopes to `daemon_events` for reconnect. Store enough event payload to restore frontend state after reconnect, but rely on session JSONL snapshots when replay gaps occur.

---

## 8. Proposed graph object model

### Node types

Core daemon:

- `Workspace`
- `Project`
- `ProjectAlias`
- `Runtime`
- `RuntimeGeneration`
- `SessionFile`
- `Session`
- `SessionEntry` (optional derived v0; first-class later)
- `Client`
- `ControllerLease`
- `AttentionItem`
- `Job`
- `ArtifactBlob`

PAM:

- `PamAgent`
- `PamAgentRevision`
- `PamPolicy`
- `PamRun`
- `PamTask`
- `PamInvocation`
- `PamBackgroundInvocation`
- `PamManifest`
- `PamFlowGraph`
- `ProgramRun`
- `NodeRun`
- `Checkpoint`
- `BudgetLedger`
- `ContextHandle`
- `Observation`

Prompt Workbench:

- `Recipe`
- `RecipePack`
- `ContextCommandSpec`
- `Capture`
- `ContextSourcePlan`
- `ContextBundle`
- `Preparation`
- `GenerationJob`
- `PromptArtifact`
- `PromptArtifactRevision`
- `Export`
- `FeedbackEvent`
- `TargetProfile`

### Edge types

Core/session:

- `contains`: workspace → project; project → session; runtime → generation.
- `uses`: runtime → bundle/profile; session → project.
- `current-session`: runtime → session.
- `replaced-by`: runtime generation → next generation.
- `forked-from` / `cloned-from`: session → session or entry.
- `parent-session`: session → session.
- `has-alias`: project → alias.
- `controlled-by` / `observed-by`: runtime → client/lease.

PAM:

- `contains`: run → task/invocation/manifest.
- `caused`: task → invocation; invocation → invocation.
- `consumed`: invocation/task → agent/artifact/context.
- `produced`: invocation/job → artifact/manifest/output/session.
- `governed-by`: agent/run/invocation/manifest → policy.
- `rendered-from`: manifest → revision.
- `replayed-from` / `retry-of` / `rerun-of`.
- `bound-to-session`: invocation/program node → session/runtime generation.

Prompt Workbench:

- `captures`: preparation → capture.
- `uses`: preparation → recipe/context plan/target profile.
- `includes`: context bundle → context source/session/file/artifact.
- `produces`: generation job → prompt artifact.
- `derived-from`: prompt artifact → prompt artifact.
- `exported-as`: prompt artifact → export.
- `inserted-into` / `previewed-in`: prompt artifact → session/session entry.
- `feedback-about`: feedback → prompt artifact/session/run.

---

## 9. Migration path toward graph-native transcript substrate

### Phase A — v0 sidecar graph + Pi JSONL canonical

- Daemon owns graph nodes/edges for identity and service objects.
- Session content remains in Pi JSONL.
- Store derived `SessionFile` and optional `SessionEntry` nodes.
- All service links point to session file/id and, when known, entry ids.

### Phase B — normalized transcript projections

- Add `transcript_entries` table with `(session_file_id, entry_id, parent_entry_id, type, role, timestamp, content_ref?, raw_json_sha256, raw_json_offset?)`.
- Store content excerpts or content-addressed blocks only under explicit privacy policy.
- Preserve raw JSONL file as source of truth.

### Phase C — dual-write graph transcript events

- Daemon session adapter records normalized `TranscriptEvent` objects alongside Pi JSONL writes.
- Verify replay equivalence against Pi `SessionManager.buildSessionContext()` for representative sessions.
- Export/import adapters can regenerate Pi JSONL from graph events for compatibility.

### Phase D — graph-native canonical transcript

- The canonical transcript becomes graph/event rows: sessions, entries, content blocks, tool calls/results, branches, compactions, labels.
- Pi JSONL becomes an export/import compatibility format.
- Runtime adapters use graph transcript APIs to build model context.

### Required invariants now

- Entry references must include `sessionFileId/sessionId + entryId`, not bare `entryId`.
- Every graph edge should carry provenance: parser/import event, daemon action, service mutation, or user confirmation.
- Content hashes should be recorded before moving content out of JSONL.
- Never rely on cwd-derived paths as the only session grouping key.

---

## 10. Risks with current PAM/shared stores

### `shared/pi/session-index`

Useful properties:

- Explicitly treats Pi session files as canonical.
- Index is rebuildable/non-authoritative.
- Stores derived metadata plus annotations/links.
- Handles realpaths, missing/unreadable/malformed status, warnings, scan roots.

Risks if reused unchanged:

- No workspace/project IDs or robust project alias model.
- Aliases are limited to session id, owner id, namespace, cwd, parentSession.
- Metadata is string-label oriented; insufficient for graph-native object links.
- JSON file + JSONL event sidecar is okay for an index but weak as a daemon concurrency store.
- Parser intentionally scans only bounded bytes/lines; good for summaries, not canonical transcript indexing.
- Scan-root security and symlink handling are helpful but need daemon-level policy.

### PAM storage

Useful properties:

- Existing durable concepts: agents, runs, tasks, invocations, manifests, policies, attention, flow graph, relations.
- SQLite backend already has projection tables and WAL/busy timeout.
- Kernel execution events and object projection model are close to graph thinking.

Risks:

- `MeshStore` is both domain state and runtime object graph.
- JSON backend uses full `state.json` snapshot plus `events.jsonl`.
- SQLite backend still relies on `state_snapshots` for `loadState()` and syncs projection tables; it is not yet a normalized source of truth.
- Manifest, prompt snapshots, replay inputs, agent revisions, and artifact files are external side effects outside a single transaction.
- Store root defaults to global `~/.pi/agent/pam`, not workspace/project partitioned.
- Current session references are path/session refs, not daemon runtime handles.
- Current PAM background daemon is not a live session daemon.

### Prompt Workbench persistence

Useful properties:

- Strong content hashes and compact artifact manifests.
- Clear inert prepared-prompt boundary.

Risks:

- Primary runtime state is currently module-global and session/extension shaped.
- Pi `custom` entries are compact breadcrumbs, not adequate artifact storage.
- Exports are local file side effects without daemon workspace policy unless wrapped.

---

## 11. Avoiding the sidecar-store corner

Do these now:

1. **Use stable typed object refs.** Every domain object should have a graph node/ref even if its payload lives in a JSON blob.
2. **Store edges as rows, not just embedded link arrays.** Embedded links are hard to query, migrate, and validate.
3. **Record provenance for derived facts.** Distinguish parsed-from-JSONL, user-created, daemon-created, PAM-created, Prompt-Workbench-created.
4. **Keep indexes rebuildable, but domain rows authoritative.** Session summaries can be rebuilt; project IDs, artifact IDs, leases, run IDs, and user links cannot be casually regenerated.
5. **Use content-addressed blobs for large content.** Avoid stuffing prompts/transcripts/tool outputs in random JSON columns.
6. **Version every event/object schema.** Migration to graph-native transcripts needs adapters, not guesswork.
7. **Design APIs around refs, not file paths.** File paths are properties/aliases; daemon APIs should accept `projectId`, `runtimeId`, `sessionFileId`, object refs.
8. **Make privacy/retention policy part of storage.** Especially before adding transcript FTS or Prompt Workbench captures.

Avoid:

- “Just add labels to `PiSessionIndexRecord`” for project/PAM/Prompt Workbench relationships.
- Storing all graph edges as Pi JSONL `custom` entries.
- Using `sessionPath` as a live runtime control-plane identity.
- Treating canonical remote URL as globally unique project identity.
- Building frontend views by scraping raw JSON blobs instead of projections.

---

## 12. Invalid assumptions / alternative designs

### Invalid assumptions

1. **SQLite automatically makes the system graph-native.** It does not. The schema/event model makes it graph-ready; SQLite is only the v0 engine.
2. **Project equals git root.** Monorepos, nested repos, no-VCS directories, symlinks, and worktrees break this.
3. **Canonical remote equals project.** Forks, mirrors, origin renames, private/public URL forms, and multiple remotes break this.
4. **Pi `sessionId` identifies the live thing the user controls.** It identifies a JSONL transcript. The daemon controls runtimes.
5. **A sidecar index can become authoritative later by adding fields.** Without typed events/edges and stable IDs, it becomes a migration trap.
6. **Graph-native means storing every token/message in SQLite immediately.** v0 should avoid duplicating transcript content; normalize identity and relationships first.
7. **Current PAM SQLite can be copied into daemon storage as-is.** It remains snapshot-backed and service-specific.

### Alternative designs

1. **JSON sidecar first**
   - Pros: fastest, similar to current shared index.
   - Cons: poor concurrency, weak queries, likely recreates the sidecar corner.
   - Verdict: acceptable only for throwaway spikes, not v0 acceptance criterion 7.

2. **SQLite graph/object/event store**
   - Pros: local, transactional, queryable, easy packaging, compatible with current PAM direction.
   - Cons: graph traversals are manual; schema discipline required.
   - Verdict: recommended v0.

3. **Dedicated embedded graph DB**
   - Pros: native traversal/query model.
   - Cons: packaging/runtime risk, less aligned with existing Bun/Node local app constraints.
   - Verdict: evaluate after v0 schema proves graph workload.

4. **Event-sourced log as sole canonical store with projections**
   - Pros: clean replay/audit and migration.
   - Cons: harder to implement quickly; projection bugs can block product work.
   - Verdict: use append-only daemon events for mutations, but allow domain tables as canonical rows in v0.

5. **Keep Pi default session directories**
   - Pros: native Pi `/resume` compatibility.
   - Cons: path-derived grouping conflicts with explicit project identity; back compat is non-goal.
   - Verdict: import/index existing defaults, but create daemon-owned sessions under daemon roots.

---

## 13. Recommended v0 acceptance framing

For v0, storage is successful if:

1. two daemon-owned runtimes can persist distinct runtime/session/project records;
2. frontend restart can list runtimes/sessions from daemon store and reconnect to live runtime state when daemon is still alive;
3. daemon restart marks previous live runtimes as `lost` but can reopen sessions from `session_files`;
4. controller leases are fenced by runtime generation and expire/recover correctly;
5. session JSONL files remain readable by Pi `SessionManager`;
6. project aliases can be inspected and conflicts are not silently merged;
7. PAM/Prompt Workbench/session relationships are queryable as graph edges, not only embedded labels;
8. no full transcript content is duplicated without explicit privacy/indexing policy.
