# Storage Caller Inventory

Comprehensive map of all `MeshStore` API callers across PAM.

## Write Paths

### High-frequency runtime mutations (hot path)
These execute on every task creation, status change, and invocation update.

**RuntimeRepo methods** (src/core/storage/runtimeRepo.ts):
- `createTaskAndRun()` → `store.update("runtime.createTaskAndRun", ...)`
  - Creates new task + run in `state.tasks` and `state.runs`
  - Calls `writeAgentMetadata()` and `writePromptSnapshot()` as side-effects
  - **Impact**: Every agent task spawn hits this
  
- `markTaskRunning()` → `store.update("runtime.markTaskRunning", ...)`
  - Updates task status from queued → running
  - Minimal state change
  
- `finalizeTask()` → `store.update("runtime.finalizeTask", ...)`
  - Updates task and parent run status (succeeded/failed/cancelled)
  - May update `state.agents` depth counters
  - **Impact**: High frequency during execution
  
- `createInvocation()` → `store.update("runtime.createInvocation", ...)`
  - Adds invocation to `state.invocations`
  - Associates with task/agent
  
- `finalizeInvocation()` → `store.update("runtime.finalizeInvocation", ...)`
  - Updates invocation status and results
  - May store structured output
  
- `createBackgroundInvocation()` → `store.update("runtime.createBackgroundInvocation", ...)`
  - Adds to `state.backgroundInvocations`
  
- `updateBackgroundInvocation()` → `store.update("runtime.updateBackgroundInvocation", ...)`
  - Updates background job status
  
- `ensureAgentRecord()` → `store.update("runtime.ensureAgentRecord", ...)`
  - Creates or returns existing agent record
  - Calls `writeAgentMetadata()` + `writePromptSnapshot()` afterwards
  
- `ensureOrUpdateAgentRecord()` → `store.update("runtime.ensureOrUpdateAgentRecord", ...)`
  - Creates or updates agent record with new config
  - Calls `writeAgentMetadata()` afterwards
  
- `setAgentStatus()` → `store.update("runtime.setAgentStatus", ...)`
  - Enables/disables agent
  - Calls `writeAgentMetadata()` afterwards

**Note**: All RuntimeRepo.update() calls include:
1. Synchronous state mutation
2. Async side-effect: file writes (agent.json, prompt snapshots)
3. Post-update: `store.record()` for audit events

### Event logging
**Events are appended via `store.record()` calls throughout the system**:

- `services/agentEvolution.ts` - evolution events
- `services/actions.ts` - action execution events
- `services/gates.ts` - gate decision events
- `services/dispatch.ts` - dispatch events
- `services/projections.ts` - projection sync events
- `services/messages.ts` - message events
- `kernel/execution-log/meshStoreLog.ts` - kernel execution log

Each calls `store.record(eventType, outputs, extra)` which:
1. Redacts sensitive fields
2. Appends to `store.appendEvent()`

### State registry updates
**RegistryRepo** (src/core/storage/registryRepo.ts):
- `setTypedRegistry()` → `store.update("registry.setTypedRegistry", ...)`
  - Updates `state.typedRegistry` (system-level typed data)

**GovernanceRepo** (src/core/storage/governanceRepo.ts):
- Gate decision updates via `store.update()`
- Relation edge recording via events

### Full state persistence
- `store.save(state)` - explicit full state write
  - Used at critical checkpoints
  - JSON backend: writes state.json
  - SQLite backend: updates state_snapshots table

## Hot Read Paths

### Status/dashboard queries (cheap reads)
- `store.getStatusSnapshot()` → returns `StatusSnapshot`
  - Counts: runs, tasks, invocations, backgroundInvocations, attentionOpen
  - **Expected call frequency**: Every Pi `/pam status` or dashboard refresh
  - **Current JSON cost**: Full state load + count
  - **SQLite target**: Single query to projections

- `store.listAttentionItems(options?)` → returns `AttentionItem[]`
  - Filters from state.attentionItems
  - **Expected call frequency**: Dashboard, `/pam attention` command
  - **Current JSON cost**: Full state load + filter
  - **SQLite target**: Query attention_items table

- `store.listCompletionRefs(options?)` → returns `CompletionRef[]`
  - Filters from state.completions
  - **Expected call frequency**: Completion suggestions
  - **Current JSON cost**: Full state load + filter
  - **SQLite target**: Query completion_refs table

### Event reads
- `store.readEvents(filter?)` → returns `MeshEvent[]`
  - Reads from events.jsonl (JSON) or mesh_events (SQLite)
  - Filter by eventType, limit
  - **Current JSON cost**: Linear scan of JSONL
  - **SQLite target**: Indexed query on event_type, auto limit

### Full state loads
- `store.load()` → returns `MeshState`
  - Runtime startup: services/runs.ts, kernel initialization
  - Called once at startup + explicit reloads
  - JSON backend: parses state.json
  - SQLite backend: reconstructs from tables

### Rare/special reads
- `store.readPromptSnapshot(ref)` → returns string | undefined
  - JSON backend: reads from files in prompt-snapshots dir
  - SQLite backend: currently returns undefined (not implemented)
  - Used for diagnostics/UI inspection

- `store.replay()` → returns MeshState
  - JSON backend: replays event log
  - SQLite backend: delegates to loadState()
  - Used for state verification

## Async Work Inside store.update() Callbacks

⚠️ **Critical pattern**: RuntimeRepo makes async calls inside update callbacks.

**Current behavior (JSON backend)**:
- Callback is executed synchronously (full state mutation)
- Async file writes happen **after** callback returns
- Post-update: `store.record()` called

**Issue for SQLite migration**:
- If callback is async, transaction boundaries become unclear
- Solution: Separate pre-mutation async work from state change

**Examples**:

1. **RuntimeRepo.ensureAgentRecord()**
   ```ts
   const agent = await store.update("...", state => {
     // Synchronous: mutate state
     state.agents[id] = agent;
     return agent;
   });
   // Async: side-effects outside callback
   await writeAgentMetadata(agent);
   await store.writePromptSnapshot(...);
   ```

2. **RuntimeRepo.createTaskAndRun()**
   - Callback: synchronously creates task + run
   - Post-callback: record audit event

## Access Patterns by Service

### services/runs.ts
- Startup: `store.load()` once
- Status queries: `store.getStatusSnapshot()`
- Event queries: `store.readEvents()`

### services/dispatch.ts
- Task creation: calls RuntimeRepo.createTaskAndRun()
- Task finalization: calls RuntimeRepo.finalizeTask()
- Events: `store.record()` for dispatch events

### services/gates.ts
- Gate decisions: `store.update()` via GovernanceRepo
- Events: `store.record()`

### services/actions.ts
- Invocation creation: RuntimeRepo.createInvocation()
- Invocation finalization: RuntimeRepo.finalizeInvocation()
- Events: `store.record()`

### services/projections.ts
- Reads full state: `store.load()` for sync
- Updates: `store.update()` to normalize

### kernel/execution-log/
- All events: `store.record()`

## Summary

| Category | Frequency | Cost (JSON) | SQLite Target |
|----------|-----------|------------|----------------|
| Task/Run create | Very High | Full state load + save | Single row insert |
| Task/Run finalize | Very High | Full state load + save | Single row update |
| Status snapshot | High | Full state load + count | Projection query |
| Attention items | High | Full state load + filter | Table query |
| Event append | Moderate | Append to JSONL | Insert to table |
| Full state load | Low | Parse large JSON | Reconstruct from tables |

**Key insight**: Task and run mutations are the highest-frequency operations. SQLite should optimize these with row-oriented updates instead of whole-state rewrites.
