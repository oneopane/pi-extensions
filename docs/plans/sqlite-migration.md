## Phase 0 — Baseline and safety

### Step 1 — Inventory current storage callers

**Description**  
Map every caller of `MeshStore.load/save/update/readEvents/getStatusSnapshot/listAttentionItems/listCompletionRefs`.

**Files**
- Read:
  - `packages/pam/src/store.ts`
  - `packages/pam/src/core/storage/*.ts`
  - `packages/pam/src/core/storage/runtimeRepo.ts`
  - `packages/pam/src/core/storage/registryRepo.ts`
  - `packages/pam/src/core/storage/governanceRepo.ts`
  - `packages/pam/src/services/**/*.ts`
  - `packages/pam/src/kernel/**/*.ts`

**Acceptance criteria**
- Documented list of write paths.
- Documented list of hot read paths.
- Identified any `store.update(... async ...)` callbacks doing nontrivial async work.

---

### Step 2 — Add storage migration design doc

**Description**  
Create a concrete migration spec before changing defaults.

**Create**
- `packages/pam/docs/sqlite-default-migration.md`

**Include**
- Current JSON default behavior.
- SQLite target behavior.
- Migration modes:
  - dry-run
  - migrate
  - verify
  - rollback/export
- Env flags.
- Data safety rules.
- Known limitations.

**Acceptance criteria**
- Doc explains how existing users move from JSON to SQLite.
- Doc includes emergency rollback instructions.

---

## Phase 1 — Harden current SQLite backend

### Step 3 — Add SQLite busy timeout

**Description**  
Configure SQLite to fail quickly/clearly instead of blocking indefinitely.

**Edit**
- `packages/pam/src/core/storage/sqliteBackend.ts`

**Implementation**
- Add env:
  - `PAM_SQLITE_BUSY_TIMEOUT_MS`
- In `database()` after open:

```ts
db.exec(`pragma busy_timeout = ${timeout}`);
db.exec("pragma journal_mode = wal");
db.exec("pragma foreign_keys = on");
```

**Tests**
- `packages/pam/test/sqlite-storage.test.ts`

**Acceptance criteria**
- SQLite initializes with busy timeout.
- Invalid timeout env falls back safely.
- Typecheck/tests pass.

---

### Step 4 — Add SQLite backend capability metadata

**Description**  
Expose backend kind/capabilities so diagnostics and migration can reason about active storage.

**Edit**
- `packages/pam/src/core/storage/backend.ts`
- `packages/pam/src/core/storage/jsonBackend.ts`
- `packages/pam/src/core/storage/sqliteBackend.ts`
- `packages/pam/src/store.ts`

**Add**
```ts
interface PamStoreBackend {
  readonly kind: "json" | "sqlite";
  capabilities?: {
    transactional: boolean;
    projectionTables: boolean;
    staleLockRecovery: boolean;
  };
}
```

**Acceptance criteria**
- `/pam status` or internal status can report backend kind.
- Tests cover both JSON and SQLite backend kind.

---

### Step 5 — Add SQLite health check method

**Description**  
Provide a lightweight check for database readability, WAL mode, schema version, and counts.

**Edit**
- `packages/pam/src/core/storage/backend.ts`
- `packages/pam/src/core/storage/sqliteBackend.ts`
- `packages/pam/src/core/storage/jsonBackend.ts`
- `packages/pam/src/store.ts`

**Add**
```ts
getHealth?(): Promise<PamStoreHealth>
```

**Tests**
- `packages/pam/test/sqlite-storage.test.ts`

**Acceptance criteria**
- SQLite health returns schema version, path, WAL/busy timeout where possible.
- JSON health returns lock path and state path.
- No command behavior changes yet.

---

## Phase 2 — Make migration tooling production-grade

### Step 6 — Add migration status command

**Description**  
Let users inspect JSON and SQLite migration readiness.

**Edit**
- `packages/pam/src/cli.ts`
- Possibly `packages/pam/src/registerUi.ts`
- `packages/pam/src/ui/commandMetadata.ts`

**Add CLI**
```bash
oneopane-agent-mesh sqlite status --store <dir> --sqlite-path <path>
```

**Output**
- JSON state exists?
- SQLite exists?
- SQLite schema version.
- JSON counts.
- SQLite counts.
- Verification mismatch summary.

**Acceptance criteria**
- Command works without mutating files.
- Handles missing JSON or missing SQLite.
- Test added.

---

### Step 7 — Add migration backup creation

**Description**  
Before migration, create a backup manifest and copy current JSON files.

**Edit**
- `packages/pam/src/core/storage/sqliteMigration.ts`

**Add**
- option:
```ts
backupDir?: string
```

**Backup**
- `state.json`
- `events.jsonl`
- critical dirs:
  - `invocations/`
  - `prompt-snapshots/`
  - `agent-revisions/`
- migration report includes backup path and hashes.

**Acceptance criteria**
- Migration with backup writes backup files.
- Report includes backup refs.
- Dry-run does not create backup unless explicit.

---

### Step 8 — Add migration idempotency marker

**Description**  
Record migration metadata in SQLite so reruns are safe and auditable.

**Edit**
- `packages/pam/src/core/storage/sqliteBackend.ts`
- `packages/pam/src/core/storage/sqliteMigration.ts`

**Add table**
```sql
migration_runs(
  migration_id text primary key,
  source_state_sha256 text,
  source_events_sha256 text,
  started_at text,
  completed_at text,
  report_json text
)
```

**Acceptance criteria**
- Re-running migration updates/imports safely.
- Report includes previous migration count.
- Verification still passes.

---

### Step 9 — Add rollback/export command

**Description**  
Allow reconstructing JSON from SQLite snapshot for rollback.

**Create/Edit**
- `packages/pam/src/core/storage/sqliteExport.ts`
- `packages/pam/src/cli.ts`

**Add CLI**
```bash
oneopane-agent-mesh sqlite export-json --sqlite-path <path> --out-dir <dir>
```

**Export**
- `state.json` from `state_snapshots`
- `events.jsonl` from `mesh_events`
- migration report

**Acceptance criteria**
- Exported JSON store can be opened by `JsonMeshStoreBackend`.
- Test round-trips SQLite → JSON.

---

### Step 10 — Add migration verification command

**Description**  
Make verification independently runnable.

**Edit**
- `packages/pam/src/core/storage/sqliteMigration.ts`
- `packages/pam/src/cli.ts`

**Add CLI**
```bash
oneopane-agent-mesh sqlite verify --store <dir> --sqlite-path <path>
```

**Acceptance criteria**
- Compares JSON/source counts to SQLite counts.
- Reports mismatches with category names.
- Nonzero/`ok:false` when mismatched.

---

## Phase 3 — Reduce whole-state rewrite dependency

### Step 11 — Add row-oriented runtime write methods to backend

**Description**  
Introduce backend methods for hot runtime mutations without deleting/rebuilding all projections.

**Edit**
- `packages/pam/src/core/storage/backend.ts`
- `packages/pam/src/core/storage/sqliteBackend.ts`
- `packages/pam/src/core/storage/jsonBackend.ts`

**Add optional methods**
```ts
upsertRun?(run: MeshRun): Promise<void>
upsertTask?(task: MeshTask): Promise<void>
upsertInvocation?(invocation: AgentInvocation): Promise<void>
upsertBackgroundInvocation?(background: BackgroundInvocation): Promise<void>
upsertAttentionItem?(item: AttentionItem): Promise<void>
```

JSON implementation can delegate to `updateState`.

**Acceptance criteria**
- Methods exist and are tested on SQLite.
- Existing callers unchanged.

---

### Step 12 — Refactor RuntimeRepo create/update task paths

**Description**  
Use row-oriented backend methods where available while preserving snapshot compatibility.

**Edit**
- `packages/pam/src/core/storage/runtimeRepo.ts`
- `packages/pam/src/store.ts`

**Target methods**
- `createTaskAndRun`
- `markTaskRunning`
- `finalizeTask`

**Acceptance criteria**
- SQLite updates only affected rows where possible.
- JSON behavior unchanged.
- Existing runtime tests pass.

---

### Step 13 — Refactor invocation paths

**Description**  
Move invocation write paths to row-oriented methods.

**Edit**
- `packages/pam/src/core/storage/runtimeRepo.ts`

**Target methods**
- `createInvocation`
- `finalizeInvocation`
- `createBackgroundInvocation`
- `updateBackgroundInvocation`

**Acceptance criteria**
- SQLite projection rows are updated incrementally.
- `state_snapshots` remains compatible or periodically refreshed.
- Tests pass.

---

### Step 14 — Define snapshot sync policy

**Description**  
Decide when SQLite `state_snapshots.raw_json` is updated.

**Options**
- update on every mutation for compatibility
- update periodically
- update on shutdown/explicit checkpoint
- update transactionally only for mutations not yet normalized

**Edit**
- `packages/pam/docs/sqlite-default-migration.md`
- `packages/pam/src/core/storage/sqliteBackend.ts`

**Acceptance criteria**
- Policy documented.
- Tests assert `loadState()` remains accurate after normalized writes.

---

### Step 15 — Add transaction helper with no external await rule

**Description**  
Centralize SQLite transaction boundaries and make misuse easier to detect.

**Edit**
- `packages/pam/src/core/storage/sqliteBackend.ts`

**Add**
```ts
private transaction<T>(label: string, fn: (db: SyncDatabase) => T): T
```

Avoid async callback.

**Acceptance criteria**
- Internal writes use sync transaction helper.
- No `await` inside SQLite transaction helper callbacks.
- Typecheck passes.

---

## Phase 4 — Make reads SQLite-native

### Step 16 — Add native list/get runtime queries

**Description**  
Avoid loading full state for common reads.

**Edit**
- `packages/pam/src/core/storage/backend.ts`
- `packages/pam/src/core/storage/sqliteBackend.ts`
- `packages/pam/src/core/storage/jsonBackend.ts`
- `packages/pam/src/core/storage/runtimeRepo.ts`

**Add**
```ts
getRun?(id): Promise<MeshRun | undefined>
listRuns?(): Promise<MeshRun[]>
getTask?(id): Promise<MeshTask | undefined>
getInvocation?(id): Promise<AgentInvocation | undefined>
```

**Acceptance criteria**
- RuntimeRepo uses native methods when available.
- SQLite reads use indexed tables.
- JSON remains compatible.

---

### Step 17 — Add native relation/gate/registry tables or defer explicitly

**Description**  
Decide whether to normalize remaining key state categories before default switch.

**Files**
- `packages/pam/src/core/storage/sqliteBackend.ts`
- docs

**Categories**
- relations
- gate decisions
- typed registry
- typed revisions
- inquiries
- artifacts/attachments

**Acceptance criteria**
- Each category is either normalized or explicitly documented as snapshot-backed for v1 default.
- No ambiguity before default switch.

---

### Step 18 — Make status/dashboard entirely SQLite projection-backed

**Description**  
Ensure passive UI/status does not call full-state load in SQLite mode.

**Edit**
- `packages/pam/src/services/runs.ts`
- `packages/pam/src/registerSupport.ts`
- possibly projection services

**Acceptance criteria**
- In SQLite mode, startup refresh uses only cheap projection queries.
- Full dashboard may still load richer data explicitly.
- Test uses fake locked/slow full state but status still returns.

---

## Phase 5 — Default-switch preparation

### Step 19 — Add config flag for default backend mode

**Description**  
Prepare default switch without forcing it immediately.

**Edit**
- `packages/pam/src/store.ts`

**Env**
```bash
PAM_STORE_BACKEND=json|sqlite|auto
```

**Behavior**
- `json`: current JSON
- `sqlite`: current SQLite
- `auto`: if SQLite exists use it; else JSON until migrated

**Acceptance criteria**
- Tests cover all modes.
- Current default remains JSON for this step.

---

### Step 20 — Add auto-migration mode behind explicit env

**Description**  
Let users opt into automatic migration on startup.

**Edit**
- `packages/pam/src/store.ts`
- `packages/pam/src/core/storage/sqliteMigration.ts`

**Env**
```bash
PAM_AUTO_MIGRATE_SQLITE=1
```

**Behavior**
- If JSON exists and SQLite missing, run migration with backup.
- If migration fails, fall back to JSON and report warning.

**Acceptance criteria**
- Test successful auto-migration.
- Test failed auto-migration fallback.

---

### Step 21 — Add Pi UI/admin warnings

**Description**  
Expose storage backend and migration readiness in `/pam doctor` or `/pam status`.

**Edit**
- `packages/pam/src/registerUi.ts`
- `packages/pam/src/services/runs.ts`
- `packages/pam/src/ui/commandMetadata.ts`

**Acceptance criteria**
- `/pam doctor` shows backend kind, SQLite path, schema version, migration status.
- If JSON default is still active, shows opt-in instructions.

---

### Step 22 — Run live opt-in SQLite smoke test

**Description**  
Test in real Pi with SQLite env.

**Manual**
```bash
PAM_STORE_BACKEND=sqlite PAM_SQLITE_PATH=~/.pi/agent/pam/pam.sqlite pi
```

**Test**
- `/reload`
- `/pam status`
- typed agent run
- attention/dashboard
- Prompt Workbench still unaffected
- restart Pi and verify records persist

**Acceptance criteria**
- No stale lock files.
- No UI startup hang.
- Records persist across restart.
- Migration report verifies.

---

## Phase 6 — Make SQLite default

### Step 23 — Flip default to SQLite for new stores

**Description**  
New PAM stores should use SQLite unless explicitly overridden.

**Edit**
- `packages/pam/src/store.ts`
- docs

**Behavior**
- If `PAM_STORE_BACKEND=json`, use JSON.
- If `PAM_STORE_BACKEND=sqlite`, use SQLite.
- If unset:
  - use SQLite for new stores
  - for existing JSON-only stores, follow migration policy from next step

**Acceptance criteria**
- New temp store defaults to SQLite in tests.
- Existing JSON store is not silently abandoned.

---

### Step 24 — Existing JSON store default behavior

**Description**  
Choose safe behavior for existing JSON stores.

**Recommended**
- If JSON exists and SQLite does not:
  - do not auto-migrate silently
  - use JSON
  - show warning/instructions
- If SQLite exists:
  - use SQLite

**Edit**
- `packages/pam/src/store.ts`
- `packages/pam/docs/sqlite-default-migration.md`

**Acceptance criteria**
- Existing JSON users are not surprised.
- New users get SQLite.
- Warning tells exact migration command.

---

### Step 25 — Add explicit one-command migration UX

**Description**  
Expose migration as a Pi/PAM command, not just CLI.

**Edit**
- `packages/pam/src/registerUi.ts`
- `packages/pam/src/ui/commandMetadata.ts`

**Command**
```text
/pam sqlite migrate --verify --backup
/pam sqlite status
/pam sqlite export-json
```

**Acceptance criteria**
- User can migrate from inside Pi.
- Command displays report path.
- Verification failures are visible.

---

### Step 26 — Update docs for default SQLite

**Edit**
- `packages/pam/README.md`
- `packages/pam/docs/agent-dispatch.md`
- `packages/pam/docs/durable-behaviors.md`
- `packages/pam/docs/sqlite-default-migration.md`

**Acceptance criteria**
- Docs say SQLite is default for new stores.
- JSON compatibility and rollback are documented.
- Env overrides are documented.

---

## Phase 7 — Cleanup and hardening

### Step 27 — Add slow transaction diagnostics

**Description**  
Log or warn when storage mutations exceed threshold.

**Edit**
- `packages/pam/src/core/storage/sqliteBackend.ts`
- `packages/pam/src/core/storage/jsonBackend.ts`

**Env**
```bash
PAM_STORE_SLOW_MS=100
```

**Acceptance criteria**
- Slow writes report label and duration.
- Tests can trigger warning without flakiness.

---

### Step 28 — Add concurrency tests

**Description**  
Prove SQLite handles multi-store/multi-process-ish access better.

**Tests**
- `packages/pam/test/sqlite-storage.test.ts`

**Cases**
- two `MeshStore` instances same SQLite file
- concurrent task updates
- concurrent status reads during writes
- busy timeout behavior

**Acceptance criteria**
- Tests pass reliably.
- No stale custom lock file involved.

---

### Step 29 — Add migration compatibility tests

**Description**  
Ensure migrated JSON and live SQLite behavior match.

**Tests**
- `packages/pam/test/sqlite-migration-compat.test.ts`

**Flow**
1. Create JSON store with agents/tasks/invocations/events.
2. Migrate to SQLite.
3. Run same service reads against both.
4. Compare normalized projections.

**Acceptance criteria**
- Key projections match.
- Event counts match.
- Reports verify.

---

### Step 30 — Final full validation

**Commands**
```bash
bun run typecheck:pam
bun run typecheck:test:pam
cd packages/pam && bun test test/store.test.ts test/sqlite-storage.test.ts test/structured-output.test.ts
cd packages/pam && bun test test
```

**Manual**
- JSON existing-store startup.
- New SQLite default startup.
- Explicit JSON override.
- Migration + rollback.
- Real Pi `/pam status`, `/pam dashboard`, typed model run.

**Acceptance criteria**
- Tests pass.
- Manual validation passes.
- Any unrelated failures documented.

---

## Final migration policy recommendation

When ready to flip default:

1. **New stores:** SQLite by default.
2. **Existing JSON-only stores:** keep using JSON and show migration prompt/warning.
3. **Existing SQLite stores:** use SQLite.
4. **Explicit override:** always respected:
   - `PAM_STORE_BACKEND=json`
   - `PAM_STORE_BACKEND=sqlite`
5. **Migration is explicit and backed up** unless user opts into auto-migration.

This avoids data-loss surprises while moving the system toward SQLite as the primary persistence layer.
