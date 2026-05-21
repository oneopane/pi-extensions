# Shared Pi session index implementation plan

## 15. Atomically coherent implementation plan

### Step 1 — Add session-index public contract

Description:

Create the shared module shape and type contract.

Execution items:

- Read `packages/shared/package.json` for export style.
- Read `packages/shared/src/pi/index.ts` for Pi barrel style.
- Add `packages/shared/src/pi/session-index/types.ts`.
- Add `packages/shared/src/pi/session-index/index.ts`.

Verification:

```bash
bun run typecheck:shared
```

---

### Step 2 — Add safe Pi session parser

Description:

Parse Pi JSONL session headers and bounded metadata.

Execution items:

- Read Pi `session-format.md` for header and entry shape.
- Read `packages/shared/src/improvement/evidence/sessionSearch.ts` for JSONL parsing and warning style.
- Add `packages/shared/src/pi/session-index/parse.ts`.
- Add parser tests in `packages/shared/test/pi-session-index.test.ts`.

Verification:

```bash
cd packages/shared && bun test test/pi-session-index.test.ts
bun run typecheck:test:shared
```

---

### Step 3 — Add scan root resolution and safety checks

Description:

Resolve default/custom scan roots and enforce allowed-root behavior.

Execution items:

- Read `packages/shared/src/storage/paths.ts` for path resolution conventions.
- Read `packages/shared/src/improvement/evidence/sessionSearch.ts` for allowed-root and symlink patterns.
- Add `packages/shared/src/pi/session-index/roots.ts`.

Verification:

```bash
cd packages/shared && bun test test/pi-session-index.test.ts
```

---

### Step 4 — Add filesystem scanner

Description:

Walk session roots and parse `.jsonl` session files.

Execution items:

- Add `packages/shared/src/pi/session-index/scan.ts`.
- Test bounded walking, symlink handling, malformed files, and root warnings.

Verification:

```bash
cd packages/shared && bun test test/pi-session-index.test.ts
bun run typecheck:shared
```

---

### Step 5 — Add index store

Description:

Persist derived records and annotation events.

Execution items:

- Read `packages/shared/src/storage/events.ts` for JSONL helpers.
- Read `packages/shared/src/storage/jsonBackend.ts` for atomic JSON conventions.
- Read `packages/shared/src/storage/store.ts` for singleton/update queue style.
- Add `packages/shared/src/pi/session-index/store.ts`.

Verification:

```bash
cd packages/shared && bun test test/pi-session-index.test.ts
```

---

### Step 6 — Add register/annotate/link operations

Description:

Let callers register exact session files and attach logical metadata.

Execution items:

- Add `packages/shared/src/pi/session-index/register.ts`.
- Test registration by file path, realpath dedupe, annotations, and links.

Verification:

```bash
cd packages/shared && bun test test/pi-session-index.test.ts
bun run typecheck:test:shared
```

---

### Step 7 — Add query/resolve API

Description:

Support ergonomic lookup by IDs, owners, labels, cwd, namespace, and paths.

Execution items:

- Add `packages/shared/src/pi/session-index/query.ts`.
- Test all query dimensions.

Verification:

```bash
cd packages/shared && bun test test/pi-session-index.test.ts
```

---

### Step 8 — Add rebuild flow

Description:

Rebuild derived index state from session roots while preserving sidecar annotations where possible.

Execution items:

- Implement `rebuildPiSessionIndex`.
- Test deleted/missing sessions, updated mtimes, and preserved annotations.

Verification:

```bash
cd packages/shared && bun test test/pi-session-index.test.ts
```

---

### Step 9 — Add SDK adapter

Description:

Bridge Pi SDK-created sessions into the index.

Execution items:

- Read `examples/sdk/11-sessions.ts` for custom session dir usage.
- Read `dist/core/session-manager.d.ts` for `SessionManager` signatures.
- Add `packages/shared/src/pi/session-index/adapters.ts`.
- Keep direct `SessionManager` import inside `adapters.ts` only.

Verification:

```bash
cd packages/shared && bun test test/pi-session-index.test.ts
bun run typecheck:shared
```

---

### Step 10 — Add optional CLI/subprocess helper

Description:

Support registration of subprocess-created sessions.

Execution items:

- Read `docs/json.md` and `docs/rpc.md` for JSON/RPC session behavior.
- Read `examples/extensions/subagent/index.ts` for subprocess launch pattern.
- Add helper functions to `adapters.ts` for:
  - resolving RPC `get_state.sessionFile`;
  - matching JSON header session ID by scanning a known session dir.

Verification:

```bash
cd packages/shared && bun test test/pi-session-index.test.ts
```

---

### Step 11 — Add optional session-layout helper

Description:

If physical grouping is still desired, add minimal sessionDir allocation.

Execution items:

- Add `packages/shared/src/pi/session-layout/*`.
- Implement:
  - `sanitizeSessionPathSegment`
  - `allocatePiSessionTarget`
  - `toPiSessionCliArgs`
  - `createPiSessionManager`
- Keep this optional and index-compatible.

Verification:

```bash
cd packages/shared && bun test test/pi-session-index.test.ts
bun run typecheck:shared
```

---

### Step 12 — Add package exports and docs

Description:

Expose the new APIs and document usage.

Execution items:

- Edit `packages/shared/package.json`.
- Edit `packages/shared/src/pi/index.ts`.
- Edit `packages/shared/README.md`.
- Add examples:
  - index active SDK session;
  - index subprocess session;
  - query PAM worker sessions;
  - optional `sessionDir` allocation.

Verification:

```bash
bun run typecheck:shared
bun run test:shared
```

---

### Step 13 — Integrate PAM SDK dispatch

Description:

Use shared index when PAM creates/opens SDK sessions.

Execution items:

- Read `packages/pam/src/sdkDispatch.ts`.
- Read `packages/pam/src/core/runtime/modelExecutor.ts`.
- Read `packages/pam/src/core/types/runtime.ts`.
- Edit `sdkDispatch.ts` to register created/opened session files with metadata:
  - namespace `pam`
  - owner kind `agent` or `invocation`
  - run/task/invocation labels.

Verification:

```bash
bun run typecheck:pam
bun run test:pam
```

---

### Step 14 — Add PAM session binding metadata

Description:

Surface index metadata in durable PAM records.

Execution items:

- Read `packages/pam/src/kernel/runtime/sessionContext.ts`.
- Read `packages/pam/src/kernel/execution-log/piSessionLog.ts`.
- Read `packages/pam/src/kernel/execution-log/branch.ts`.
- Include index/session metadata in `pam.agent_session.selected` or invocation activities.

Verification:

```bash
bun run typecheck:pam
bun run test:pam
```
