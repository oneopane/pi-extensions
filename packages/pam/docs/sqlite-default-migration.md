# SQLite Default Migration Design

**Status**: Pre-release design for Phase 2-6 of sqlite-migration.md

## Overview

This document specifies the migration path from JSON to SQLite as the default PAM storage backend, including:
- Current JSON behavior (baseline)
- SQLite target behavior (v1 default)
- Migration modes (dry-run, migrate, verify, rollback/export)
- Configuration and environment flags
- Data safety rules and guarantees
- Known limitations and compatibility notes

## Part 1: Current JSON Default Behavior

### Baseline State
- **Default backend**: JSON (until explicitly changed)
- **Files**:
  - `state.json` - full MeshState object (all tasks, runs, agents, etc.)
  - `events.jsonl` - append-only event log
  - Subdirs: `agents/`, `invocations/`, `prompt-snapshots/`, etc.
- **Lock mechanism**: Custom `.lock` file in store root
- **Persistence model**: Full state write on every `store.save()` or `store.update()`
- **Concurrency**: Single writer (lock-protected), concurrent readers

### API Behavior
```ts
store.update(label, (state) => { /* mutate synchronously */ })
// Writes full state.json after callback returns
// Then records audit event
```

### Performance Characteristics
- Task creation: O(n) where n = full state size
- Status queries: O(n) - full state load + filter
- Event append: O(1) - append to JSONL

## Part 2: SQLite Target Behavior

### Schema
```sql
-- Core entity tables
state_snapshots(id, created_at, raw_json);
mesh_events(id, event_type, timestamp, payload_json);

-- Normalized runtime tables  
mesh_runs(id, agent_id, status, created_at, completed_at, ...);
mesh_tasks(id, run_id, status, parent_task_id, depth, created_at, ...);
agent_invocations(id, task_id, status, created_at, results_json, ...);
background_invocations(id, status, created_at, ...);

-- Projection tables
attention_items(id, type, created_at, resolved_at, ...);
completion_refs(id, type, label, ...);

-- Metadata
migration_runs(migration_id, source_sha256, target_sha256, ...);
```

### API Behavior
```ts
store.update(label, (state) => { /* mutate synchronously */ })
// Inserts/updates individual rows instead of rewriting all
// Updates state_snapshots periodically (see snapshot sync policy)
// Records audit event
```

### Performance Characteristics
- Task creation: O(1) - single row insert
- Status queries: O(1) - indexed projection query
- Event append: O(1) - indexed insert
- Full state load: O(n) - reconstruct from tables (cached)

### Snapshot Sync Policy (v1 tentative)
- **On mutation**: Update affected rows only
- **Periodic**: Refresh `state_snapshots.raw_json` every N mutations or on explicit checkpoint
- **Rationale**: Compatibility with existing code + performance
- **Trade-off**: Some APIs (readPromptSnapshot, replay) may be snapshot-backed

## Part 3: Migration Modes

### 1. Dry-run mode
```bash
oneopane-agent-mesh sqlite migrate --store ~/.pi/agent/pam --dry-run
```
**Behavior**:
- Reads JSON state.json and events.jsonl
- Validates schema version
- Counts each entity type
- Reports what WOULD be migrated
- No files created/modified
- Exit code 0 if valid, 1 if issues

**Output**:
```
Dry-run migration check: ~/.pi/agent/pam
Source: JSON (state.json, events.jsonl)
Target: pam.sqlite

Counts:
  agents: 3
  runs: 15
  tasks: 42
  invocations: 128
  events: 1,234

No issues found. Ready to migrate.
```

### 2. Migrate mode (with backup)
```bash
oneopane-agent-mesh sqlite migrate --store ~/.pi/agent/pam \
  --backup ~/.pi/agent/pam/backups/2025-05-19T14:30:00Z
```
**Behavior**:
- Pre-checks (dry-run)
- Creates backup dir with copies of state.json, events.jsonl
- Creates backup manifest (hashes, timestamps, counts)
- Creates or opens pam.sqlite
- Imports JSON into SQLite tables
- Records migration_runs entry
- Verifies counts match
- Exit code 0 on success, 1 on failure

**Output**:
```
Migration started: ~/.pi/agent/pam
Backup location: ~/.pi/agent/pam/backups/2025-05-19T14:30:00Z

Backup manifest:
  state.json sha256: abc123...
  events.jsonl sha256: def456...
  created_at: 2025-05-19T14:30:00Z

Importing...
  agents: 3
  runs: 15
  tasks: 42
  invocations: 128
  events: 1,234

Verifying... OK

SQLite migration complete. Schema version: 1
Migration ID: mig-2025-05-19-14-30-00z-...
```

### 3. Verify mode
```bash
oneopane-agent-mesh sqlite verify --store ~/.pi/agent/pam \
  --sqlite-path ~/.pi/agent/pam/pam.sqlite
```
**Behavior**:
- Compares JSON counts to SQLite table counts
- Reports mismatches by entity type
- Checks migration_runs table for history
- Exit code 0 if counts match, 1 if mismatch

**Output**:
```
Verification: ~/.pi/agent/pam

JSON state.json:
  agents: 3
  runs: 15
  tasks: 42

SQLite pam.sqlite:
  agents: 3
  runs: 15
  tasks: 42

Status: VERIFIED

Previous migrations: 1
  mig-2025-05-19-14-30-00z-...
    source_sha256: abc123...
    completed_at: 2025-05-19T14:30:02Z
```

Or with mismatch:
```
Status: MISMATCH
  runs: JSON=15, SQLite=14 (MISSING 1)
  tasks: JSON=42, SQLite=42 (OK)

Emergency rollback: Copy backup files back to state.json/events.jsonl
  Backup path: ~/.pi/agent/pam/backups/2025-05-19T14:30:00Z
```

### 4. Export/Rollback mode
```bash
oneopane-agent-mesh sqlite export-json \
  --sqlite-path ~/.pi/agent/pam/pam.sqlite \
  --out-dir /tmp/pam-export
```
**Behavior**:
- Reads SQLite tables
- Reconstructs state.json from state_snapshots or normalized tables
- Reconstructs events.jsonl from mesh_events
- Outputs to out-dir with manifest
- Suitable for rollback: `cp /tmp/pam-export/* ~/.pi/agent/pam/`
- Exit code 0 on success

**Output**:
```
Export started from pam.sqlite
Output directory: /tmp/pam-export

Writing state.json...
Writing events.jsonl...
Writing manifest.json...

Export complete.
To rollback: cp /tmp/pam-export/* ~/.pi/agent/pam/
```

## Part 4: Environment Flags

### Backend Selection
```bash
# Use JSON (current default until flipped)
PAM_STORE_BACKEND=json

# Use SQLite
PAM_STORE_BACKEND=sqlite

# Auto-detect: SQLite if exists, else JSON (for v1 during flip)
PAM_STORE_BACKEND=auto  # (future default after flip)
```

### SQLite Configuration
```bash
# Default: ~/.pi/agent/pam/pam.sqlite
PAM_SQLITE_PATH=~/.pi/agent/pam/pam.sqlite

# Busy timeout (ms) - fail fast if locked
PAM_SQLITE_BUSY_TIMEOUT_MS=5000

# Slow transaction warning threshold (ms)
PAM_STORE_SLOW_MS=100
```

### Auto-Migration (optional, experimental)
```bash
# If JSON exists and SQLite doesn't, migrate on startup
PAM_AUTO_MIGRATE_SQLITE=1

# Backup directory for auto-migration (required if enabled)
PAM_AUTO_MIGRATE_BACKUP_DIR=~/.pi/agent/pam/backups
```

## Part 5: Data Safety Rules

### Guarantees
1. **No silent data loss**: Migration always creates backup before overwriting
2. **Idempotent**: Re-running migration on same files is safe (migration_runs tracking)
3. **Verifiable**: Post-migration verification compares counts and hashes
4. **Rollback**: Export command reconstructs JSON from SQLite for emergency rollback

### Pre-migration Checklist
- [ ] JSON state.json exists and is readable
- [ ] events.jsonl exists and is readable (can be empty)
- [ ] No Pi/PAM processes running on this store
- [ ] Backup destination writable and has space
- [ ] SQLite database not already running

### Post-migration Validation
- [ ] Count verification passes
- [ ] Hash verification passes (if backup manifest available)
- [ ] One test task creation works
- [ ] One test event append works
- [ ] Status snapshot query works

### Rollback Procedure
**If migration verification fails**:
```bash
# 1. Restore JSON backup
cp ~/.pi/agent/pam/backups/2025-05-19T14:30:00Z/state.json ~/.pi/agent/pam/
cp ~/.pi/agent/pam/backups/2025-05-19T14:30:00Z/events.jsonl ~/.pi/agent/pam/

# 2. Switch backend
export PAM_STORE_BACKEND=json

# 3. Restart Pi
pi
```

**If partial SQLite corruption**:
```bash
# Export from SQLite backup
oneopane-agent-mesh sqlite export-json \
  --sqlite-path ~/.pi/agent/pam/backups/pam.sqlite.backup \
  --out-dir /tmp/restore

# Restore JSON
cp /tmp/restore/* ~/.pi/agent/pam/

# Use JSON backend
export PAM_STORE_BACKEND=json
pi
```

## Part 6: Known Limitations (v1)

### JSON-only APIs
- `store.readPromptSnapshot()` - returns undefined in SQLite mode
- `store.replay()` - delegates to loadState() instead of replaying events

### Schema Normalization
**v1 scope**: The following state categories are snapshot-backed and read via state_snapshots:
- relations (gate edges)
- typed registry
- typed revisions
- inquiries
- artifact links

**Future work**: Normalize these categories in separate tables (Phase 4, Step 17).

### File system artifacts
The following continue to live in file system (not SQLite):
- Agent definitions (agent.json, artifacts)
- Prompt snapshots (txt files)
- Invocation manifests
- Message files

SQLite references these via paths/hashes, not content storage.

### Concurrency
- SQLite busy timeout prevents indefinite blocking
- Multiple PAM processes on same SQLite will use busy-waiting (not ideal)
- Recommended: One writer, concurrent readers (same as JSON)

## Part 7: Migration Policy (Recommended)

### For existing JSON-only stores
**Behavior** (after Phase 6 flip):
- If JSON exists and SQLite missing: keep using JSON
- Show warning with migration command and documentation
- Migration is explicit and user-initiated

**Rationale**: Avoid surprises; don't auto-migrate without explicit opt-in

### For new stores (after Phase 6 flip)
- Default to SQLite
- JSON override: `PAM_STORE_BACKEND=json`

### For stores with SQLite already
- Prefer SQLite
- JSON fallback: `PAM_STORE_BACKEND=json` or delete SQLite and restart

### Explicit overrides (always respected)
```bash
export PAM_STORE_BACKEND=json    # Force JSON
export PAM_STORE_BACKEND=sqlite  # Force SQLite
```

## Part 8: Timeline and Phases

| Phase | Focus | Default | Notes |
|-------|-------|---------|-------|
| 0 | Baseline & design | JSON | This doc |
| 1 | Harden SQLite | JSON | Timeouts, health checks |
| 2 | Migration tooling | JSON | CLI commands |
| 3-4 | Optimize reads/writes | JSON | Row-oriented updates |
| 5 | Prepare flip | JSON | Config flags, warnings |
| 6 | Make default | SQLite | New stores use SQLite |
| 7 | Final validation | SQLite | Tests, diagnostics |

## Questions and Decisions

### Q: When to refresh state_snapshots?
**A (v1 tentative)**: On every 10th mutation or explicit checkpoint. Revisit after Phase 3 profiling.

### Q: How long to keep migration_runs history?
**A (v1)**: Keep all. Truncate manually if needed.

### Q: Should auto-migration be enabled by default?
**A (v1)**: No. Require explicit `PAM_AUTO_MIGRATE_SQLITE=1`.

### Q: What about multi-process PAM instances?
**A (v1)**: Not recommended. Use one writer, or add lock manager (Phase 7).

---

**Document version**: 1.0  
**Status**: Ready for Phase 1 implementation  
**Next**: Step 3 — Add SQLite busy timeout
