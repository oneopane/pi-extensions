# Durable workflow agent artifacts and reuse

## Goal

Make every workflow subagent invocation durable and inspectable, then allow safe reuse of completed read-mode agents when their inputs match.

Today durable storage exists only for `loop()` actions under `.pdw/loops`. Direct `agent()` calls are transient: their prompts/results are shown in live dashboard state and then retained only in memory. Large intermediate results also pressure the parent tool response because the workflow must return or prompt-inline prior outputs if later agents need them.

This plan introduces a run-scoped artifact store for all workflow agents.

## Non-goals

- Do not couple `packages/workflows` to PAM internals.
- Do not expose arbitrary filesystem APIs inside workflow scripts.
- Do not persist model thinking text by default.
- Do not make write-capable agents auto-reusable.
- Do not move workflow/domain orchestration semantics into `packages/shared`.

## Storage layout

Default production storage should live outside the repository to avoid VCS noise. Tests may inject a temp root.

```text
<artifact-root>/
  runs/
    <run-id>/
      manifest.json
      events.jsonl
      workflow-result.json
      agents/
        001-repo-inventory/
          manifest.json
          prompt.md
          events.jsonl
          tool-events.jsonl
          result.md            # string result
          result.json          # structured/non-string result
  cache/
    <workflow-name>/
      <agent-key>/
        <cache-hash>.json
```

The run manifest should include:

- workflow name/description;
- run id;
- cwd;
- artifact root/run dir;
- created/updated timestamps;
- agent records with label, key, phase, status, mode, cache/reuse metadata, refs, stats, and hashes.

## Runtime API

Add a constrained `artifacts` global to the workflow VM:

```js
const refs = await artifacts.list()
const text = await artifacts.read('agents/001-repo-inventory/result.md')
const summary = await artifacts.summary()
const manifest = artifacts.manifestPath
```

Rules:

- reads are scoped to the current run directory;
- writes are runtime-owned, not arbitrary script writes in the MVP;
- returned summaries are compact and stable;
- final synthesis agents can receive artifact refs instead of large inline prior outputs.

## Durable direct agents

Extend direct `agent()` options:

```js
const inventory = await agent('Inspect the repository.', {
  key: 'repo-inventory',
  label: 'repo inventory',
  mode: 'read',
  reuse: 'auto',
})
```

Fields:

- `key`: stable agent identity for artifact paths and reuse;
- `mode`: `read | verify | write`, reusing the same tool-mode vocabulary as durable loop actions;
- `reuse`: `off | auto | required`.

Default compatibility:

- `key` defaults to the label or sequence-derived label;
- `mode` defaults to current behavior unless specified;
- `reuse` defaults to `off`;
- `agent()` still returns the result value.

## Reuse policy

Automatic reuse is allowed only when all are true:

1. `reuse` is `auto` or `required`;
2. `key` is present;
3. `mode` is `read`;
4. a cache record exists for the computed cache key;
5. the cached record is complete and compatible.

Cache key inputs should include at least:

- workflow name;
- agent key;
- prompt;
- label/phase;
- schema;
- mode;
- model if supplied;
- generated per-agent instructions;
- workflow args hash.

This intentionally does **not** promise workspace-change detection in the first version. Because stale reads are possible, reuse is opt-in and read-mode only.

`reuse: 'required'` should fail if no compatible cache entry exists.

Write-mode agents should still be durable but must not be auto-reused; skipping them would skip side effects.

## Output changes

The `workflow` tool final response should stay compact and include artifact refs:

```text
Workflow completed with 4 agent(s) and 0 loop(s).
Artifacts: <artifact-root>/runs/<run-id>/manifest.json
- #1 repo inventory: agents/001-repo-inventory/result.md
- #2 synthesis: agents/002-synthesis/result.json
```

`details` should include artifact manifest/run paths and compact agent artifact refs. It should not need to embed every full intermediate result once artifacts exist.

## Implementation steps

1. Add an artifact store module with safe path handling, JSON/JSONL writes, result materialization, cache reads/writes, and compact summaries.
2. Extend workflow runtime options/results to accept an artifact store and expose the `artifacts` VM global.
3. Persist every direct `agent()` prompt/result/session event. Also persist loop agent starts/ends through the shared runtime callbacks where practical.
4. Add direct-agent `key`, `mode`, and `reuse` options. Use read-mode tool selection when `mode` is specified.
5. Wire the `workflow` tool to create a run-scoped store using the registry `runId`; include manifest path in final response/details.
6. Update README and workflow global typings.
7. Add unit tests for artifact path safety, direct-agent persistence, VM artifact reads, and read-mode reuse.

## Validation

Minimum deterministic validation:

```bash
bun run typecheck:workflows
bun run test:workflows
```

During iteration, prefer targeted tests:

```bash
cd packages/workflows && bun test tests/workflow-runtime.test.ts tests/workflow-tool.test.ts
```
