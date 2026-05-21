# Updated Design 2 — Shared Pi session index API, with optional session-dir layout helpers

## 1. Decision update

Yes: Design 2 should be reframed around a shared **Pi session index API**.

The primary reusable API should help extensions and SDK/subprocess launchers maintain a searchable, rebuildable index over Pi session JSONL files. Physical session directory allocation via `--session-dir` / `SessionManager.create(cwd, sessionDir)` becomes an optional helper, not the core abstraction.

This gives us:

```text
Pi session files remain canonical.
The shared package indexes and annotates them.
Extensions can find, relate, and label sessions without moving files.
Optional layout helpers can still choose sessionDir for newly created sessions.
```

This is still **not** about splitting one live Pi session into multiple files. Pi remains one JSONL file per session, with branch/tree structure inside the file.

---

## 2. Problem statement

PAM, subagents, read-only inquiries, handoff flows, and future Pi extensions need to organize and discover Pi sessions by logical meaning:

- which agent owns this session?
- which run/invocation created it?
- is it a worker/reviewer/scout/coordinator session?
- what parent session did it fork or hand off from?
- where is the current session file?
- which session should be resumed for this agent?
- which sessions belong to this project/workflow?

A pure layout allocator only solves part of this by choosing where **new** sessions are created. It does not help much with:

- existing sessions,
- default Pi sessions,
- sessions created by normal interactive Pi,
- sessions created by subprocesses without a custom `--session-dir`,
- logical relationships across directories.

So the better shared primitive is:

> A headless shared API that indexes Pi session files and stores logical annotations/relationships over them, while treating Pi JSONL files as source of truth.

---

## 3. Pi constraints and capabilities

Relevant Pi behavior:

- Sessions are JSONL files.
- Each session file has a `session` header with:
  - `id`
  - `cwd`
  - `timestamp`
  - optional `parentSession`
- Entries form an in-file tree via `id` / `parentId`.
- `/tree` branches inside the same file.
- `/fork` and `/clone` create new files.
- Default storage is under `~/.pi/agent/sessions`, organized by cwd.
- CLI supports:
  - `--session-dir <dir>`
  - `--session <path|id>`
  - `--fork <path|id>`
  - `--continue`
  - `--resume`
  - `--no-session`
- Settings/env precedence for session directory:
  1. `--session-dir`
  2. `PI_CODING_AGENT_SESSION_DIR`
  3. `sessionDir` in settings
- SDK supports:
  - `SessionManager.create(cwd, sessionDir?)`
  - `SessionManager.open(path, sessionDir?)`
  - `SessionManager.continueRecent(cwd, sessionDir?)`
  - `SessionManager.forkFrom(sourcePath, targetCwd, sessionDir?)`
  - `SessionManager.list(cwd, sessionDir?)`
- SDK sessions expose `session.sessionFile`.
- RPC `get_state` exposes `sessionFile`.
- JSON mode emits session events, but not necessarily the session file path directly.

Implication:

- The index should parse/scan session files itself.
- SDK/RPC integrations can register exact session paths.
- JSON/print subprocess integrations may need to scan known roots or use `--session-dir` to make session resolution reliable.

---

## 4. Proposed package/module structure

Primary module:

```text
packages/shared/src/pi/session-index/
  types.ts
  parse.ts
  roots.ts
  scan.ts
  store.ts
  query.ts
  register.ts
  adapters.ts
  index.ts
```

Optional secondary module:

```text
packages/shared/src/pi/session-layout/
  types.ts
  sanitize.ts
  roots.ts
  allocate.ts
  adapters.ts
  index.ts
```

Package exports:

```jsonc
{
  "exports": {
    "./pi/session-index": "./src/pi/session-index/index.ts",
    "./pi/session-layout": "./src/pi/session-layout/index.ts"
  }
}
```

Pi barrel:

```ts
// packages/shared/src/pi/index.ts
export * as sessionIndex from "./session-index/index";
export * as sessionLayout from "./session-layout/index";
```

Recommendation:

- Build `session-index` first.
- Add `session-layout` only as an optional creation helper.

---

## 5. Public TypeScript API

### 5.1 Core index types

```ts
export interface PiSessionIndexRecord {
  sessionFile: string;
  realSessionFile: string;
  sessionDir: string;

  sessionId?: string;
  cwd?: string;
  parentSession?: string;

  createdAt?: string;
  modifiedAt: string;
  sizeBytes: number;
  indexedAt: string;

  namespace?: string;       // "pam", "subagent", "handoff", etc.
  ownerKind?: string;       // "agent", "run", "invocation", etc.
  ownerId?: string;
  purpose?: string;         // "worker", "reviewer", "scout"
  labels?: Record<string, string>;

  links?: PiSessionLink[];

  status: "present" | "missing" | "unreadable" | "malformed";
  warnings: string[];
}

export interface PiSessionLink {
  relation:
    | "parent"
    | "child"
    | "forked-from"
    | "handoff-from"
    | "owned-by"
    | "created-for"
    | string;
  target: string;
  metadata?: Record<string, unknown>;
}
```

### 5.2 Store API

```ts
export interface PiSessionIndexStoreOptions {
  cwd?: string;
  indexDir?: string;
  scope?: "global" | "project" | "custom";
}

export interface PiSessionIndexStore {
  load(): Promise<PiSessionIndexState>;
  save(state: PiSessionIndexState): Promise<void>;

  register(record: PiSessionRegisterInput): Promise<PiSessionIndexRecord>;
  annotate(input: PiSessionAnnotateInput): Promise<PiSessionIndexRecord>;
  link(input: PiSessionLinkInput): Promise<PiSessionIndexRecord>;

  query(query: PiSessionQuery): Promise<PiSessionIndexRecord[]>;
  resolve(ref: PiSessionRef): Promise<PiSessionIndexRecord | undefined>;

  rebuild(options?: PiSessionRebuildOptions): Promise<PiSessionIndexState>;
}

export function createPiSessionIndexStore(
  options?: PiSessionIndexStoreOptions,
): PiSessionIndexStore;
```

### 5.3 File registration/query helpers

```ts
export interface PiSessionRegisterInput {
  sessionFile: string;
  namespace?: string;
  ownerKind?: string;
  ownerId?: string;
  purpose?: string;
  labels?: Record<string, string>;
  links?: PiSessionLink[];
}

export function indexPiSessionFile(
  input: PiSessionRegisterInput,
): Promise<PiSessionIndexRecord>;

export function queryPiSessions(
  query: PiSessionQuery,
  options?: PiSessionIndexStoreOptions,
): Promise<PiSessionIndexRecord[]>;

export function resolvePiSessionRef(
  ref: PiSessionRef,
  options?: PiSessionIndexStoreOptions,
): Promise<PiSessionIndexRecord | undefined>;
```

### 5.4 Scanning API

```ts
export interface PiSessionRootSpec {
  root: string;
  label?: string;
  allowMissing?: boolean;
}

export interface PiSessionScanOptions {
  roots?: PiSessionRootSpec[];
  cwd?: string;
  includeDefaultPiRoot?: boolean;
  includeProjectRoots?: boolean;
  allowedRoots?: string[];
  maxFiles?: number;
  maxDepth?: number;
  maxBytesPerFile?: number;
}

export function scanPiSessionRoots(
  options?: PiSessionScanOptions,
): Promise<PiSessionScanResult>;

export function rebuildPiSessionIndex(
  options?: PiSessionRebuildOptions,
): Promise<PiSessionIndexState>;
```

### 5.5 SDK adapter API

```ts
export interface IndexedPiSessionMetadata {
  namespace?: string;
  ownerKind?: string;
  ownerId?: string;
  purpose?: string;
  labels?: Record<string, string>;
  links?: PiSessionLink[];
}

export function registerSessionManager(
  sessionManager: {
    getSessionFile(): string | undefined;
    getSessionId?(): string;
    getSessionDir?(): string;
    getCwd?(): string;
  },
  metadata?: IndexedPiSessionMetadata,
  options?: PiSessionIndexStoreOptions,
): Promise<PiSessionIndexRecord | undefined>;

export function createIndexedPiSessionManager(
  input: {
    cwd: string;
    sessionDir?: string;
    metadata?: IndexedPiSessionMetadata;
    index?: PiSessionIndexStoreOptions;
  },
): SessionManager;
```

Decision on importing `SessionManager`:

- `session-index` core should not import Pi SDK.
- `adapters.ts` may import `SessionManager` from `@earendil-works/pi-coding-agent`.
- This keeps parsing/indexing usable without SDK runtime coupling.

---

## 6. Internal architecture

### `parse.ts`

Reads a Pi JSONL file safely.

Responsibilities:

- parse the first `session` header;
- optionally scan bounded entries for:
  - latest `session_info`
  - first user message
  - custom PAM entries
- tolerate active files with partial last lines;
- report malformed lines as warnings, not always fatal.

### `roots.ts`

Resolves safe scan roots and index storage roots.

Default scan roots:

- `~/.pi/agent/sessions`
- `<cwd>/.pi/sessions`
- caller-provided roots

Default index storage:

- global: `~/.pi/agent/session-index`
- project: `<cwd>/.pi/session-index`
- custom: explicit `indexDir`

### `scan.ts`

Walks allowed roots and finds `.jsonl` files.

Rules:

- reject symlink roots by default;
- skip symlink children by default;
- bound depth/file count;
- realpath each session file;
- parse each candidate via `parse.ts`.

### `store.ts`

Stores derived records and caller annotations.

Recommended backing:

```text
index.json        # atomic derived/current state
events.jsonl      # annotation/link/register events
```

Use conventions similar to existing shared storage:

- JSONL append helper pattern from `storage/events.ts`
- atomic JSON write pattern from `storage/jsonBackend.ts`
- singleton/update queue style from `storage/store.ts`

Important distinction:

- File-derived facts are rebuildable projections.
- Caller annotations/links are sidecar data.
- The index is not a replacement for Pi session files.

### `query.ts`

Supports lookup by:

- session ID
- session file
- realpath
- cwd
- namespace
- owner kind/id
- purpose
- label
- parentSession
- modified time

### `adapters.ts`

Thin helpers for:

- SDK session registration;
- optional `SessionManager.create(cwd, sessionDir)`;
- subprocess session resolution from known roots.

---

## 7. Path safety and sanitization

The index must treat paths as untrusted.

Rules:

1. All scan roots must be allowed explicitly or be known defaults.
2. Reject symlink roots by default.
3. Skip symlink directory entries by default.
4. Use `realpath()` for indexed files.
5. Store both displayed path and real path.
6. Never follow arbitrary path traversal from annotations.
7. Never write into session JSONL files as part of indexing.
8. Never move or rename sessions.
9. Bounded scanning:
   - `maxFiles`
   - `maxDepth`
   - `maxBytesPerFile`
10. Active/malformed files produce warnings rather than corrupting the whole rebuild.

For optional layout helpers:

- sanitize every path segment;
- reject `.` / `..`;
- reject absolute segment overrides;
- verify final path remains under root.

---

## 8. CLI adapter strategy for `pi --session-dir`

Index-only mode does not require `--session-dir`.

However, for subprocesses, `--session-dir` is still useful because it makes the created session easy to find.

Recommended subprocess strategy:

### RPC mode

Best path:

1. Start Pi with desired flags.
2. Call `get_state`.
3. Read `data.sessionFile`.
4. Register exact session file in index.

### SDK mode

Best path:

1. Create session.
2. Read `session.sessionFile`.
3. Register exact session file in index.

### JSON/print subprocess mode

If exact path is not exposed:

1. Allocate or choose a known session directory.
2. Spawn with:

```ts
["--mode", "json", "-p", "--session-dir", targetDir, prompt]
```

3. Capture header `session.id` from stdout if available.
4. Scan `targetDir` for a `.jsonl` header with that ID.
5. Register the matched file.

If caller uses `--no-session`, register nothing or register a synthetic ephemeral record only if useful for telemetry.

Optional CLI helper:

```ts
toPiSessionCliArgs({ sessionDir })
// ["--session-dir", sessionDir]
```

But this belongs to optional `session-layout`, not the core index.

---

## 9. SDK adapter strategy

Primary SDK indexing helper:

```ts
const { session } = await createAgentSession({
  cwd,
  sessionManager: SessionManager.create(cwd, sessionDir),
});

await registerSessionManager(sessionManagerOrSession, {
  namespace: "pam",
  ownerKind: "agent",
  ownerId: agentId,
  purpose: "worker",
});
```

Convenience wrapper:

```ts
const sm = createIndexedPiSessionManager({
  cwd,
  sessionDir,
  metadata: {
    namespace: "pam",
    ownerKind: "agent",
    ownerId: agentId,
  },
});
```

For opening existing sessions:

```ts
const sm = SessionManager.open(sessionPath, sessionDir);
await registerSessionManager(sm, metadata);
```

When opening an existing session, passing `sessionDir` still matters because future `newSession` / branch extraction behavior may use that directory.

---

## 10. Optional layout allocator strategy

If physical organization is still desired, add a small `session-layout` module.

Example:

```ts
const target = allocatePiSessionTarget({
  cwd,
  scope: "project",
  namespace: "pam",
  segments: ["agents", agentId, "runs", runId],
});

const sm = SessionManager.create(cwd, target.sessionDir);

await registerSessionManager(sm, {
  namespace: "pam",
  ownerKind: "agent",
  ownerId: agentId,
  labels: {
    runId,
    sessionDir: target.sessionDir,
  },
});
```

But the index must work even when no custom layout is used.

---

## 11. Manifest/index strategy

The index is warranted and should be core.

But it must be explicitly non-authoritative for Pi session contents.

Recommended state:

```ts
interface PiSessionIndexState {
  schemaVersion: 1;
  recordsByRealPath: Record<string, PiSessionIndexRecord>;
  aliases: {
    bySessionId: Record<string, string[]>;
    byOwnerId: Record<string, string[]>;
    byNamespace: Record<string, string[]>;
  };
  updatedAt: string;
}
```

Recommended sidecar events:

```text
pi_session.registered
pi_session.annotated
pi_session.linked
pi_session.missing
pi_session.reindexed
```

Do not treat this as a manifest that Pi must honor. Pi can open sessions without it.

---

## 12. Integration points

### PAM

Current PAM should index sessions when SDK dispatch creates or opens them.

Integration points:

- `packages/pam/src/sdkDispatch.ts`
  - register `session.sessionFile` after SDK creation/open.
  - for new sessions, optionally pass a layout-provided `sessionDir`.
- `packages/pam/src/core/runtime/modelExecutor.ts`
  - preserve/update `sessionRoot`.
- `packages/pam/src/core/storage/runtimeRepo.ts`
  - persist `AgentSessionRef`.
- `packages/pam/src/core/executor/activeSessionRegistry.ts`
  - continue one-live-writer-per-session-path safety.
- `packages/pam/src/kernel/runtime/sessionContext.ts`
  - `pam.agent_session.selected` can include index metadata.
- `packages/pam/src/kernel/execution-log/piSessionLog.ts`
  - still writes durable PAM events into the active Pi session as custom entries.
- `packages/pam/src/registerSupport.ts`
  - current session path extraction can feed index registration.

### Subagents

The current subagent example uses JSON mode and `--no-session`.

If subagents should become persistent:

- use `--session-dir` only to make path resolution easy;
- index the resulting file with:
  - agent name
  - task ID
  - parent session
  - purpose.

### Read-only inquiries

`packages/pam/src/inquiry.ts` currently creates explicit temp session paths.

Better future pattern:

- use a temp or project sessionDir;
- let Pi own filename;
- index with purpose `read-only-inquiry`;
- store `inquiryId` as owner/label.

### Future extensions

Any extension can:

- register the active session on `session_start`;
- annotate sessions on command/tool completion;
- query sessions by role or owner;
- link parent/child session relationships.

---

## 13. Risks and non-goals

### Risks

- Index can become stale.
- Sessions can be deleted outside the index.
- Annotations may be lost if only stored in sidecar index.
- Scanning large session roots can be expensive.
- Active sessions may be partially written.
- Logical index may hide the fact that files are physically scattered.
- Multiple tools may write index annotations concurrently.

### Mitigations

- Rebuildable scan path.
- Atomic state writes.
- Append-only annotation events.
- Bounded scans.
- Realpath normalization.
- Warnings for missing/unreadable/malformed sessions.
- Store exact `sessionFile` in PAM runtime records when available.

### Non-goals

- Do not move active Pi session files.
- Do not rewrite Pi session JSONL files.
- Do not shard one Pi session.
- Do not own JSONL filenames.
- Do not replace Pi `SessionManager`.
- Do not require the index to open/resume a session.

---

## 14. Test strategy

Add:

```text
packages/shared/test/pi-session-index.test.ts
```

Test areas:

1. Parse:
   - valid header
   - parentSession
   - session_info
   - malformed line warnings
2. Scan:
   - finds `.jsonl`
   - skips non-jsonl
   - bounded max files/depth
   - symlink root rejection
   - symlink child skipping
3. Store:
   - register record
   - annotate record
   - link records
   - reload state
   - atomic save behavior
4. Query:
   - by sessionId
   - by cwd
   - by namespace
   - by ownerId
   - by label
   - by parentSession
5. Rebuild:
   - preserves annotations where possible
   - marks missing files
6. SDK adapter:
   - indexes `SessionManager.create(cwd, sessionDir)`
   - does not require model/API key
7. Export smoke:
   - `@oneopane/shared/pi/session-index` loads.

Verification:

```bash
bun run typecheck:shared
bun run typecheck:test:shared
cd packages/shared && bun test test/pi-session-index.test.ts
bun run test:shared
```
