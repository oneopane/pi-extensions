# Phase 9 Flow Spawn/Await Integration

Integrate nonblocking agent execution into PAM flow runtime.

## Goals
- Add `flow.spawn(agent, input, options?)` returning durable background handle.
- Add `flow.await(handle, options?)` returning terminal result.
- Add Flow IR spawn/await nodes.
- Preserve `flow.call()` blocking semantics and public PAM schemas.
- Keep detached fallback and durable records/session refs working.

## Checklist
- [x] Inspect existing flow API/IR/runtime and child invocation persistence.
- [x] Add flow-level spawn API using background lifecycle/executor path.
- [x] Add flow-level await API using executor await path.
- [x] Add Flow IR spawn/await node types and executor behavior.
- [x] Add graph/provenance relations if existing patterns support it.
- [x] Add focused tests for API and IR behavior.
- [x] Run focused test suite with fake SDK dispatch.
- [x] Review diff and ensure no public tool schema/fork/enqueue changes.

## Verification
- `bun test test/flow-ir.test.ts test/flow.test.ts` → 25 pass.
- `bun test test/flow.test.ts test/flow-ir.test.ts test/invocation-runner.test.ts` → 49 pass.
- `bun run tsc --noEmit 2>/dev/null || bun x tsc --noEmit` → no project tsconfig/script; command printed TypeScript help and exited 1.
- `git diff -- src/flow.ts src/kernel/flow-ir/nodes.ts src/kernel/flow-ir/executor.ts test/flow.test.ts test/flow-ir.test.ts | rg "queuePolicy|target=fork|fork"` → no enqueue or target=fork enablement; only existing fork metadata/type mentions.

## Notes
- Added `FlowSpawnHandle`, `FlowSpawnBuilder`, and `FlowAwaitResult` in `src/flow.ts`.
- `flow.spawn()` delegates to `spawnAgentService()` / `pamExecutor().submit()` via `serviceContext`, preserving detached/daemon paths.
- `flow.await()` delegates to `awaitAgentService()` and maps terminal/timeout results to flow result shape.
- Flow node events include `spawn` and `await`; `pam.flow.child_invocation` records now include `backgroundId` for spawn.
- Flow IR accepts `spawn` and `await` kinds; executor delegates to `executeSpawn` / `executeAwait` hooks.
- Non-negotiable: did not enable `queuePolicy=enqueue` or `target=fork`.
- Use explicit filesets if committing; unrelated working copy changes may exist.
