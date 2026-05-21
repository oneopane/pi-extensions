# Storage and graph model

Draft status: substantive draft.

This document defines daemon persistence for v0 while preserving Pi JSONL compatibility. It also defines the graph-shaped object model that should prevent the daemon from becoming a pile of labels beside opaque transcript files.

This document intentionally uses neutral product/domain names:

- **agent orchestration** for agents, runs, tasks, invocations, policies, manifests, flows, and projections;
- **context/artifact preparation** for captures, context bundles, recipes, preparations, generation jobs, artifacts, exports, and feedback.

Current `packages/pam` and `packages/prompt-workbench` are prior art and likely code sources, not future storage boundaries.

## Storage goals

v0 storage must support:

1. daemon restart and frontend reconnect metadata;
2. runtime/session/project/workspace identity without confusing `runtimeId` and Pi `sessionId`;
3. organized daemon-created Pi JSONL transcript files;
4. indexing/importing existing Pi JSONL transcript files without moving them by default;
5. controller lease fencing and lost-runtime recovery;
6. graph links between runtimes, session files, projects, orchestration objects, context bundles, artifacts, attention items, and jobs;
7. derived transcript indexes without duplicating full transcript content by default;
8. migration toward graph-native transcripts later.

## Storage principles

1. **The workbench owns its app data root.** Do not store daemon control/state under Pi's private `~/.pi` tree by default.
2. **Pi JSONL remains v0 transcript content format.** JSONL stores transcript bytes/tree semantics; daemon owns organization, registry, indexes, hashes, and graph links around those files.
3. **Daemon SQLite is canonical for daemon-owned objects.** Workspaces, projects, runtime records, session-file registry rows, leases, attention, jobs, graph nodes/edges, and domain objects are daemon-owned.
4. **Indexes are rebuildable unless explicitly declared canonical.** Session summaries and transcript projections can be rebuilt from JSONL; project IDs, runtime IDs, user links, leases, artifact IDs, and service objects are canonical daemon state.
5. **Do not use cwd, git root, remote URL, or Pi `sessionId` as the only durable identity.** Use explicit daemon IDs and store paths/remotes as aliases/evidence.
6. **Graph shape starts now.** Store typed nodes/edges/events in v0 even if SQLite is the backing engine.
7. **Avoid transcript privacy creep.** Do not copy full transcript content into daemon tables or FTS by default.
8. **Large content belongs in content-addressed blobs.** Artifacts, exports, prompt renders, and optional transcript-derived content should use blob refs, not random JSON columns.

## App-owned data root

Use a placeholder `WORKBENCH_HOME` until the product/app id is finalized.

A prototype may default to:

```text
~/.agent-workbench
```

A polished macOS app may use:

```text
~/Library/Application Support/<app-id>
```

Suggested v0 layout:

```text
$WORKBENCH_HOME/
  daemon/
    session-daemon.json
    session-daemon.token
    daemon.sqlite
    daemon.sqlite-wal
    daemon.sqlite-shm
  blobs/
    sha256/
      ab/
        abcdef...              # content-addressed blobs
  workspaces/
    <workspaceId>/
      workspace.json           # optional human/debug manifest
      projects/
        <projectId>/
          project.json         # optional human/debug manifest
          sessions/
            2026/
              05/
                <pi-managed-or-daemon-name>.jsonl
          exports/
          scratch/
```

Notes:

- Discovery/control files live under the app root, not `~/.pi`.
- Daemon-created sessions should use app-owned session directories.
- Existing Pi sessions from default Pi locations can be indexed/imported as external files.
- File organization is a policy decision owned by the daemon, not by cwd-derived Pi defaults.

## Canonical vs derived data

### Canonical in daemon store

The daemon is authoritative for data it creates and controls:

- daemon metadata: schema version, daemon id history, store path, protocol version;
- workspace/project identities and aliases;
- runtime records and runtime generations;
- session-file registry rows and daemon file organization decisions;
- controller leases and lease audit events;
- observer attachment metadata and reconnect cursors where persisted;
- attention items and structured UI request records;
- graph nodes, graph edges, and daemon mutation events;
- agent orchestration objects: agents, runs, tasks, invocations, policies, manifests, flows, checkpoints, projections;
- context/artifact preparation objects: captures, context bundles, recipes, preparations, generation jobs, artifacts, exports, feedback;
- content-addressed blob refs for large daemon-owned content.

### Canonical in Pi JSONL for v0

Pi JSONL remains canonical for:

- transcript header fields written by Pi;
- user/assistant/tool/bash/custom message entries;
- Pi entry ids and parent/branch/tree shape;
- model/thinking/compaction/session-info entries;
- transcript content required by Pi `SessionManager` and SDK session loading.

### Derived in daemon store

The daemon may derive and cache:

- session summary/title/name;
- first user message excerpt;
- entry count;
- active/latest leaf if discoverable;
- transcript tree/branch projection;
- message timestamps/types/roles;
- tool-call summaries;
- byte offsets, line numbers, hashes, parse warnings;
- current transcript projection used by the frontend.

Derived rows must carry parser/index version and provenance so they can be invalidated and rebuilt.

## Transcript file policy

“Pi JSONL remains canonical” means JSONL is the v0 transcript storage format. It does **not** mean:

- daemon-created sessions must live in Pi's default session directory;
- JSONL files are the only durable structures we maintain;
- graph links should be stored as Pi custom entries;
- frontend views should scrape raw JSONL directly.

### Daemon-created sessions

Daemon-created sessions should be created under `WORKBENCH_HOME` using explicit session directories when Pi SDK APIs allow it. Let Pi produce a valid JSONL filename unless a public API allows exact filename control.

The daemon records:

- app-owned path;
- realpath;
- Pi `sessionId` from the JSONL header when available;
- daemon `sessionFileId`;
- owning workspace/project;
- runtime/generation that created or selected it;
- content hash/index metadata.

### Existing/imported Pi sessions

Existing Pi sessions may live under Pi's own default paths or arbitrary external paths.

Policy:

- index external sessions in place by default;
- do not move or rewrite them automatically;
- if adopting into daemon storage, create an explicit import/copy/fork record with provenance;
- preserve original path and realpath aliases;
- never treat external path membership as project identity by itself.

### JSONL mutation policy

Do not use Pi JSONL `custom` entries as the daemon source of truth.

Allowed:

- optional compact backlinks/breadcrumbs for compatibility/debugging;
- Pi-native transcript writes performed by the SDK during normal session operation.

Not allowed:

- primary storage of orchestration state;
- primary storage of context/artifact state;
- primary storage of graph edges;
- hidden daemon-only mutations that make transcript files necessary for daemon state recovery beyond transcript content.

## Transcript identity and hashing

Use layered identity; do not rely on one field.

| Layer | Field | Purpose |
|---|---|---|
| Daemon registry | `sessionFileId` | Stable daemon object id for a known transcript file/adoption. |
| Pi transcript | `sessionId` | Pi session id from JSONL header. |
| Filesystem | `realSessionFile` | Current canonical realpath for file lookup. |
| Provenance | `originalSessionFile` | Original/imported/user-facing path. |
| Integrity | `fileSha256` / `headSha256` / `tailSha256` | Change detection, provenance, future content-addressing. |
| Entry | `entryId` plus `sessionFileId` | Stable enough v0 reference to transcript entries. |

Hashing policy for v0:

- store file size, mtime, and optional whole-file SHA-256 after indexing;
- store per-entry raw JSON SHA-256 and byte offsets if cheap;
- do not block the UI on expensive hashing for very large files;
- use hashes first for change detection/provenance, later for deduplication/content-addressed transcript migration.

Future graph edges should point to daemon refs such as:

```text
sessionFileId + entryId
```

or, when normalized entries exist:

```text
sessionEntryId
```

Never use bare `entryId` globally.

## Identity model

| ID | Owner | Stability | Meaning |
|---|---|---|---|
| `daemonId` | daemon | process/install scoped | Current daemon identity. |
| `workspaceId` | daemon | durable | User/workbench scope. |
| `projectId` | daemon/user | durable | Explicit project identity independent of paths/remotes. |
| `runtimeId` | daemon | live-record durable | Live runtime handle identity until closed/lost/replaced. |
| `runtimeGeneration` | daemon | monotonic per runtime | Current Pi session binding fence. |
| `sessionFileId` | daemon | durable | Registry id for a transcript file/adoption. |
| `sessionId` | Pi | per transcript | Pi JSONL session id; not a runtime. |
| `entryId` | Pi | per transcript file | Entry id; only safe with `sessionFileId`. |
| `nodeId` / `edgeId` | daemon | durable | Graph object ids. |
| `blobId` | daemon | content-addressed | Large content blob identity. |
| `leaseId` | daemon | TTL scoped | Controller lease token. |
| `clientId` / `connectionId` | client/daemon | client/connection scoped | Frontend identities. |

Use prefixed, sortable daemon IDs where possible: `ws_`, `proj_`, `rt_`, `sf_`, `node_`, `edge_`, `blob_`, `lease_`.

## SQLite store

SQLite is recommended for v0 because it is local, transactional, easy to package, and sufficient for explicit domain queries. SQLite does not make the system graph-native by itself; schema discipline does.

Use:

- WAL mode;
- schema migrations;
- busy timeout;
- explicit transaction boundaries around multi-row daemon mutations;
- one daemon writer process;
- content-addressed blob files for large payloads.

Exact library/migration tooling remains open.

## Proposed schema sketch

This schema is intentionally illustrative, not final DDL.

### Core metadata and events

```sql
schema_meta(
  key text primary key,
  value text not null
);

daemon_instances(
  daemon_id text primary key,
  protocol_version text not null,
  started_at text not null,
  stopped_at text,
  metadata_json text
);

daemon_events(
  event_id text primary key,
  event_type text not null,
  schema_version text not null,
  timestamp text not null,
  workspace_id text,
  project_id text,
  runtime_id text,
  runtime_generation integer,
  causality_id text,
  actor_json text,
  payload_json text not null
);
```

`daemon_events` is an audit/mutation stream and projection aid. v0 may still use domain tables as canonical rows.

### Workspaces, projects, aliases

```sql
workspaces(
  workspace_id text primary key,
  display_name text,
  root_path text,
  created_at text not null,
  updated_at text not null,
  settings_json text
);

projects(
  project_id text primary key,
  workspace_id text not null,
  display_name text,
  primary_cwd text,
  trust_level text,
  created_at text not null,
  updated_at text not null,
  metadata_json text
);

project_aliases(
  alias_id text primary key,
  project_id text not null,
  alias_type text not null,       -- path | git-root | canonical-remote | worktree-family | user | marker
  alias_value text not null,
  normalized_value text not null,
  confidence text not null,       -- explicit | strong | inferred | weak | stale
  source text,
  first_seen_at text not null,
  last_seen_at text not null,
  metadata_json text
);
```

Do not globally unique `alias_type + normalized_value` unless the product intentionally forbids collisions. Alias collisions should create review candidates/attention items, not silent project merges.

### Runtimes, session files, generations

```sql
runtimes(
  runtime_id text primary key,
  daemon_id text,
  workspace_id text not null,
  project_id text,
  state text not null,
  runtime_generation integer not null,
  display_name text,
  cwd text not null,
  agent_dir text,
  bundle_id text,
  bundle_version text,
  profile_id text,
  profile_version text,
  current_session_file_id text,
  current_session_id text,
  current_leaf_entry_id text,
  created_at text not null,
  updated_at text not null,
  last_heartbeat_at text,
  closed_at text,
  lost_at text,
  error_json text,
  metadata_json text
);

session_files(
  session_file_id text primary key,
  workspace_id text,
  project_id text,
  runtime_id text,
  session_id text,
  session_file text not null,
  real_session_file text not null,
  original_session_file text,
  session_dir text not null,
  origin text not null,            -- daemon-created | imported-pi-default | external | copied | forked
  cwd text,
  parent_session_file_id text,
  parent_session_id text,
  created_at text,
  modified_at text,
  size_bytes integer not null default 0,
  file_sha256 text,
  indexed_at text,
  parser_version text,
  index_status text not null,       -- unindexed | indexed | missing | unreadable | malformed | stale
  session_name text,
  first_user_message text,
  entry_count integer,
  active_leaf_entry_id text,
  warnings_json text,
  unique(real_session_file)
);

runtime_session_generations(
  runtime_id text not null,
  runtime_generation integer not null,
  session_file_id text,
  session_id text,
  selected_at text not null,
  reason text,                      -- startup | new | switch | fork | import | reopen
  previous_session_file_id text,
  metadata_json text,
  primary key(runtime_id, runtime_generation)
);
```

### Transcript index tables

Required v0 index can be minimal:

```sql
session_entries_index(
  session_file_id text not null,
  entry_id text not null,
  parent_entry_id text,
  entry_type text,
  role text,
  created_at text,
  line_number integer,
  byte_start integer,
  byte_end integer,
  raw_json_sha256 text,
  summary text,
  metadata_json text,
  primary key(session_file_id, entry_id)
);
```

Store summaries/excerpts only. Full content stays in JSONL unless user enables richer indexing.

### Leases and clients

```sql
clients(
  client_id text primary key,
  display_name text,
  client_kind text,
  first_seen_at text not null,
  last_seen_at text not null,
  metadata_json text
);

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
);
```

### Graph nodes and edges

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
);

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
  provenance_json text,
  properties_json text
);
```

Domain tables can reference `graph_nodes`, but hot queries should not be forced through graph joins if a direct index is clearer.

### Attention, jobs, blobs

```sql
attention_items(
  attention_id text primary key,
  workspace_id text,
  project_id text,
  runtime_id text,
  runtime_generation integer,
  severity text,
  status text not null,
  kind text not null,
  title text not null,
  summary text,
  object_refs_json text,
  default_action_json text,
  created_at text not null,
  updated_at text not null,
  dedupe_key text
);

jobs(
  job_id text primary key,
  service text not null,             -- runtime | orchestration | context-artifact | indexer | export
  workspace_id text,
  project_id text,
  status text not null,
  title text,
  started_at text,
  updated_at text,
  completed_at text,
  object_ref_json text,
  result_ref_json text,
  error_json text
);

artifact_blobs(
  blob_id text primary key,
  sha256 text not null unique,
  mime_type text,
  size_bytes integer not null,
  path text not null,
  created_at text not null,
  metadata_json text
);
```

### Agent orchestration domain tables

Names are illustrative:

```sql
orchestration_agents(...);
orchestration_runs(...);
orchestration_tasks(...);
orchestration_invocations(...);
orchestration_manifests(...);
orchestration_policies(...);
orchestration_flows(...);
```

These may initially wrap/reuse concepts from current `packages/pam`, but should register neutral graph nodes/edges and avoid future API names tied to current package names.

### Context/artifact preparation domain tables

Names are illustrative:

```sql
context_sources(...);
context_bundles(...);
recipes(...);
preparations(...);
generation_jobs(...);
artifacts(...);
exports(...);
feedback_events(...);
```

Large rendered prompts, artifact bodies, and export payloads should live as `artifact_blobs` where appropriate.

## Project/workspace linking

`projectId` is explicit and stable. Aliases are evidence.

Alias types:

- `path`: normalized realpath for cwd/subdirectory/project root;
- `git-root`: `git rev-parse --show-toplevel` realpath when available;
- `canonical-remote`: normalized remote URL without credentials;
- `worktree-family`: git common-dir or equivalent worktree grouping;
- `marker`: explicit project marker file if user opts in;
- `user`: manual alias.

Merge policy:

1. Exact explicit marker or exact known realpath/git root can auto-link.
2. Remote-only and worktree-family-only matches create candidates, not silent merges.
3. Alias collisions create attention items.
4. User-confirmed merges record provenance and can be undone if feasible.

Optional project marker:

```text
<project>/.agent-workbench/project.json
```

Do not require marker files; some projects should remain unmodified.

## Graph object model

### Core node types

- `Workspace`
- `Project`
- `ProjectAlias`
- `Runtime`
- `RuntimeGeneration`
- `SessionFile`
- `Session`
- `SessionEntry` (derived v0; first-class later)
- `Client`
- `ControllerLease`
- `AttentionItem`
- `Job`
- `ArtifactBlob`

### Agent orchestration node types

- `Agent`
- `AgentRevision`
- `Policy`
- `Run`
- `Task`
- `Invocation`
- `Manifest`
- `FlowGraph`
- `ProgramRun`
- `NodeRun`
- `Checkpoint`
- `BudgetLedger`
- `Observation`

### Context/artifact preparation node types

- `Recipe`
- `RecipePack`
- `Capture`
- `ContextSource`
- `ContextBundle`
- `Preparation`
- `GenerationJob`
- `Artifact`
- `ArtifactRevision`
- `Export`
- `FeedbackEvent`
- `TargetProfile`

### Edge types

Core/session edges:

- `contains`: workspace → project; project → session file; runtime → generation;
- `current-session`: runtime → session file/session;
- `selected-session`: runtime generation → session file;
- `replaced-by`: runtime generation → next generation;
- `forked-from` / `cloned-from`: session/session-entry → session;
- `parent-session`: session → session;
- `has-alias`: project → alias;
- `controlled-by` / `observed-by`: runtime → client/lease.

Agent orchestration edges:

- `contains`: run → task/invocation/manifest;
- `caused`: task/invocation → invocation;
- `consumed`: invocation/task → agent/artifact/context bundle/session entry;
- `produced`: invocation/job → artifact/manifest/output/session;
- `governed-by`: agent/run/invocation/manifest → policy;
- `bound-to-runtime`: invocation/program node → runtime generation;
- `bound-to-session`: invocation/program node → session file/session entry;
- `retry-of` / `rerun-of` / `replayed-from`.

Context/artifact preparation edges:

- `captures`: preparation → capture;
- `uses`: preparation → recipe/context source/target profile;
- `includes`: context bundle → context source/session/file/artifact;
- `produces`: generation job → artifact;
- `derived-from`: artifact revision → artifact revision;
- `exported-as`: artifact → export;
- `inserted-into` / `previewed-in`: artifact → session/session entry;
- `feedback-about`: feedback → artifact/session/run.

## Indexing strategy

Required v0 indexes:

```sql
create index idx_project_alias_lookup on project_aliases(alias_type, normalized_value);
create index idx_projects_workspace_updated on projects(workspace_id, updated_at desc);

create index idx_runtimes_workspace_state on runtimes(workspace_id, state, updated_at desc);
create index idx_runtimes_project_state on runtimes(project_id, state, updated_at desc);
create index idx_runtimes_session on runtimes(current_session_id);

create unique index idx_session_files_realpath on session_files(real_session_file);
create index idx_session_files_session_id on session_files(session_id);
create index idx_session_files_project_modified on session_files(project_id, modified_at desc);
create index idx_session_files_cwd_modified on session_files(cwd, modified_at desc);
create index idx_session_entries_session_type on session_entries_index(session_file_id, entry_type);

create index idx_leases_runtime_active on controller_leases(runtime_id, status, expires_at);

create index idx_graph_nodes_type_workspace on graph_nodes(node_type, workspace_id, updated_at desc);
create index idx_graph_nodes_external on graph_nodes(external_type, external_id);
create index idx_graph_edges_from_type on graph_edges(from_node_id, edge_type);
create index idx_graph_edges_to_type on graph_edges(to_node_id, edge_type);
create index idx_graph_edges_workspace_type on graph_edges(workspace_id, edge_type, created_at desc);

create index idx_daemon_events_runtime_time on daemon_events(runtime_id, timestamp);
create index idx_daemon_events_workspace_type_time on daemon_events(workspace_id, event_type, timestamp);
```

Optional/later:

- transcript full-text search;
- embeddings/semantic context indexes;
- cross-session mention/reference indexes;
- normalized content-block tables;
- graph traversal materialized views.

These require explicit privacy/retention policy before enabling by default.

## Privacy and retention

Default v0 policy:

- do not duplicate full transcript content into SQLite;
- store bounded excerpts/summaries for lists only;
- store content hashes and byte offsets where useful;
- store artifact/preparation content in blobs with explicit object records;
- make transcript FTS/embedding opt-in;
- expose retention settings per workspace/project;
- support deletion/tombstone of daemon-owned blobs and indexes without corrupting Pi JSONL transcripts.

Attention items and structured UI requests may contain sensitive command/path/tool summaries. Treat them as user data subject to retention policy.

## Migration toward graph-native transcripts

### Phase A — v0 JSONL canonical + graph sidecar

- Daemon owns graph nodes/edges and domain objects.
- Transcript content remains in Pi JSONL.
- Store `SessionFile` and optional derived `SessionEntry` nodes.
- Edges point to `sessionFileId + entryId` where needed.

### Phase B — normalized transcript projections

- Add richer `transcript_entries` rows with role/type/parent/timestamps/raw hashes/offsets.
- Optionally store excerpts or content-addressed blocks under explicit privacy policy.
- Preserve raw JSONL as source of truth.

### Phase C — dual-write transcript events

- Daemon records normalized transcript events alongside Pi JSONL writes.
- Verify replay equivalence against Pi session loading/model-context behavior.
- Keep JSONL import/export compatibility.

### Phase D — graph-native transcript canonical

- Canonical transcript becomes graph/event rows and content blocks.
- Pi JSONL becomes an import/export compatibility format.
- Runtime adapters build model context from graph-native transcript APIs.

Invariants to maintain now:

- never use bare `entryId` globally;
- graph edges carry provenance;
- content hashes exist before moving content out of JSONL;
- daemon APIs use refs, not raw file paths, wherever possible;
- sidecar indexes remain rebuildable; domain objects remain authoritative.

## Avoiding the sidecar-store corner

Do now:

1. Create graph nodes for every durable object type.
2. Store graph edges as rows, not embedded link arrays only.
3. Record provenance for derived facts and edges.
4. Keep transcript indexes rebuildable from JSONL.
5. Keep domain objects authoritative in daemon tables/events.
6. Use content-addressed blobs for large content.
7. Version every parser, event, and object schema.
8. Design APIs around typed refs.

Avoid:

- treating `sessionPath` as a runtime identity;
- storing service state in Pi JSONL custom entries;
- using current package store layouts unchanged as daemon schema;
- tying future APIs to current package names;
- treating canonical remote URL as a globally unique project id;
- building frontend views by scraping opaque JSON blobs.

## Risks and open questions

| Risk/question | Status |
|---|---|
| Exact app data root and OS app-id | Open; use `WORKBENCH_HOME` placeholder. |
| SQLite library/migration tooling | Open. |
| Session file organization | Tentative; daemon owns app-root organization, external sessions indexed in place. |
| Hashing granularity | Open; v0 can start with file hash + optional per-entry raw JSON hash. |
| Transcript content privacy | Needs explicit workspace/project retention policy before FTS/embeddings. |
| Alias mismerge | Mitigate with explicit `projectId`, provenance, and attention review. |
| Graph schema overreach | Use direct domain tables for hot queries; graph for relationships/provenance. |
| Reusing prior package stores unchanged | Avoid; reuse concepts/code selectively, not boundaries. |

## v0 acceptance criteria

Storage is successful for v0 if:

1. daemon-created sessions live under app-owned storage, not Pi private state by default;
2. existing Pi/external JSONL sessions can be indexed/imported without moving them automatically;
3. two daemon-owned runtimes persist distinct runtime/session/project records;
4. frontend restart can list runtimes/session files from daemon store and reconnect to live daemon state;
5. daemon restart marks prior live runtimes as `lost` and can reopen from known `sessionFile` when available;
6. controller leases are fenced by runtime generation and expire/recover correctly;
7. project aliases can be inspected and conflicts are not silently merged;
8. orchestration/context/artifact/session relationships are queryable as graph edges;
9. no full transcript content is duplicated without explicit privacy/indexing policy;
10. Pi JSONL files remain readable by Pi SDK session loading.
