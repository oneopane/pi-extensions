# PAM global store migration

PAM canonical state now defaults to the user-level store:

```txt
~/.pi/agent/pam/
  state.json
  events.jsonl
  agents/
  runs/
  messages/
  invocations/
```

Project-local `.lifeos/agent-mesh` directories are legacy stores. They may still be opened explicitly by CLI/tests with `--store <path>` or by setting `PAM_STORE_DIR`, but normal extension operation should not create or depend on project-local canonical PAM state.

## Configuration policy

1. Default: `MeshStore()` uses `~/.pi/agent/pam`.
2. Override: `PAM_STORE_DIR=/custom/path` is accepted for tests, migrations, and controlled deployments.
3. CLI compatibility: `--store <path>` remains an explicit override.
4. Project paths and cwd are metadata on agents/runs/invocations/artifacts, not storage roots.

## Backward compatibility

- Existing project-local stores are not auto-mutated or deleted.
- Operators can inspect them with `oneopane-agent-mesh --store .lifeos/agent-mesh ...`.
- Future migrator should replay or copy legacy `events.jsonl` into the global store, preserving original cwd metadata and adding a migration event per imported record batch.

## Session storage invariant

PAM metadata lives in `~/.pi/agent/pam`, but Pi conversation sessions remain normal Pi sessions managed by Pi SDK/SessionManager. PAM stores `AgentSessionRef` metadata (`sessionId`, optional `sessionPath`/`sessionRoot`, binding status, interactable flag) instead of creating a private `pi-sessions/` store under PAM.

## Open migration TODOs

- Add an explicit `pam migrate-store --from .lifeos/agent-mesh --to ~/.pi/agent/pam` command.
- Deduplicate imported events by eventId/artifactId.
- Emit `store.migrated` events with source path, counts, checksums, and warnings.
- Add audit report coverage for legacy-store references and project-local store usage.
