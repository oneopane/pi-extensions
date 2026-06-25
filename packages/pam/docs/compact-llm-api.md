# PAM compact LLM API

PAM keeps its typed, durable runtime and adds a smaller intent-oriented tool surface for day-to-day LLM and human orchestration. The compact surface borrows the useful ergonomics from `pi-subagents`—one obvious run entry point, compressed job control, concise progress, file-only artifact pointers, command aliases, and doctor diagnostics—without replacing PAM's registry, policies, manifests, flow algebra, sessions, audit trail, or typed outputs.

## Compact tools

All compact facades return a stable machine-readable envelope in `details` with `contractVersion: "pam.compact.v1"`, `tool`, `action`, `status`, bounded previews, explicit refs, and `next` guidance where applicable. Human text in `content[0].text` is only a summary; clients should assert `details` fields.

| Compact tool | MVP actions | Intent | Existing PAM mapping |
|---|---|---|---|
| `pam_run` | `run` | Run one typed/composite/durable agent, foreground or background. | `pam_run_typed`, `pam_run_composite`, `pam_call_agent`, `pam_spawn_agent`, plus `pam_jobs await` for blocking background completion. |
| `pam_jobs` | `list`, `show`, `await`, `logs`, `cancel`, `reconcile` | List, inspect, await, read bounded existing log/status refs, best-effort cancel, and reconcile background work. | `pam_agent_status`, `pam_await_agent`, `pam_interrupt_agent`, queue/status services, durable invocation/task records. Live steering/resume remains granular advanced behavior, not an MVP compact lifecycle promise. |
| `pam_flow` | `preview`, `run`, `draft` | Draft, preview, or run TypeScript workflows from explicit code or natural language. | `createFlow`, composite agents, `pam_run_composite`, future workflow compiler/validator/runner modules. |
| `pam_registry_compact` | `reload`, `route`, `list`, `show`, `validate`, `list-starter-packs`, `install-starter-pack` | Reload, route, list, show, validate typed definitions, and explicitly install optional userspace starter templates behind the compact v1 envelope. | Existing `pam_registry`, `pam_reload_registry`, and list/show prompt/agent/policy tools. Create/edit/approve remain granular advanced tools; starter packs copy normal project-local registry files. |
| `pam_doctor` | `diagnose` | Read-only setup/runtime/agent/workflow diagnostics with evidence-backed readiness slots. | Registry snapshot, store/status projections, schema validation, session/runtime checks, durable event inspection. |
| `pam_artifacts` | `read-ref`, `validate-ref`, `query-artifact`, `audit`, `schema-validate`, `session-search`, `session-excerpt`, `run-evidence` | Read refs, validate/query artifacts, produce audits, run schema checks, gather bounded session evidence, and summarize existing run evidence refs. | `pam_ref_read`, `pam_ref_validate`, `pam_artifact_query`, `pam_artifact`, `pam_audit`, `pam_schema_validate`, session search/excerpt tools, durable run/task/invocation/background state. |

The compact tools should become the default guidance for LLMs. Existing granular tools remain available for advanced/full mode and explicit debugging, not as the default contract.

## Compact v1 envelope details

### `pam_run`

Required top-level `details` fields: `contractVersion`, `tool: "pam_run"`, `action: "run"`, `status`, `runId`, `invocationId`, `target`, `mode`, `artifactRefs`, `policyRef`, `manifestRef`, and `next`. Optional fields include `taskId`, `backgroundId`, `sessionRef`, `processJobRef`, `logRefs`, `finalOutputRef`, `finalOutputPreview`, and `errorRef`.

Raw backend fields such as `output`, `structuredOutput`, `session`, `evidenceRefs`, and object-shaped backend `manifestRef` are not compact contract fields. They are normalized into bounded previews or typed refs.

### `pam_jobs`

The MVP action vocabulary is exactly `list | show | await | logs | cancel | reconcile`.

- `show` maps to current status lookup.
- `await` waits for terminal lifecycle status and reports `timedOut` separately from tool `status`.
- `logs` tails the bounded process-axi managed log when a detached background has `processJobRef`, and also returns durable `statusPath`, `eventsPath`, or `resultRef` refs when present. If no process log or durable refs exist, it returns `status: "not_available"` with an explicit issue.
- `cancel` maps to best-effort interruption/cancellation. Hard cancellation marks durable records cancelled and asks process-axi to stop the managed job when available, falling back to the legacy PID signal path for non-process records. It does not roll back completed tool/file side effects.
- `reconcile` reuses status lookup and exposes `reconciled`/`reconcileReason`.

`pam_jobs` distinguishes command outcome from job lifecycle: `status` is the compact command outcome; `lifecycleStatus`, `terminal`, and `timedOut` describe the job. Stable refs include `backgroundId`, `runId`, `taskId`, `invocationId`, `manifestRef`, `sessionRef`, optional `processJobRef`, `logRefs`, `finalOutputRef`, `errorRef`, and `next` where available.

### `pam_artifacts`

All artifact actions return one bounded envelope: `status`, `action`, typed ref arrays (`artifactRefs`, `manifestRefs`, `sessionRefs`, `processLogRefs`, `jjEvidenceRefs`, `workflowArtifactRefs`, `policyRefs`, `finalOutputRefs`), `issues`, `payload`, and `preview`. `run-evidence` resolves by `runId`, `invocationId`, `taskId`, or `backgroundId` and returns only refs already present in PAM store state: manifests, child/session refs, process log refs, policy decisions, durable final-output refs, artifact refs, issues, and counts. It is read-only and does not create jj snapshots, copy workflow artifacts, persist new final-output snapshots, or read arbitrary files.

### `pam_doctor`

`pam_doctor` keeps `scope`, `severity`, `counts`, and `items`, and adds compact readiness `checks` for `registry`, `approvedAgents`, `sdkDispatch`, `dummySmoke`, `executorMode`, `policyEnforcement`, `childTools`, `processAxi`, `sessionIndexing`, `jjEvidence`, and `lastOrchestrationFailure`. Readiness is derived from actual doctor items; slots not covered by the selected scope say `not checked in this scope`. `processAxi` is ready only when real processJobRef/log metadata is present in the checked evidence. `jjEvidence` remains deferred until a real bounded producer records refs.

### `pam_registry_compact`

Registry actions return the same compact v1 envelope with action-specific `counts`, compact `agents`/`prompts`/`policies`, `item`/`definition` for `show`, `validation` for `validate`, starter-pack summaries for `list-starter-packs`, install/skip/overwrite file reports plus `loadedIds` for `install-starter-pack`, `issues`, and `next` guidance. Starter packs are optional userspace files copied into `.pi/pam`; their roles are not PAM built-ins and are not advertised through `resources_discover`.

## Mapping to current tool categories

- **Typed runtime execution**: `pam_run` fronts typed agent, composite, normal-session durable call, and spawn/await paths.
- **Background/control**: `pam_jobs` compresses list/show/await/logs/cancel/reconcile and queue visibility. Resume/follow-up remains a granular advanced capability outside the compact MVP lifecycle.
- **Registry/discovery/evolution**: `pam_registry_compact` is the compact registry surface for reload/route/list/show/validate. The older `pam_registry` plus create/edit/approve tools remain available in full/advanced mode.
- **Flow/composition**: `pam_flow` wraps TypeScript flow preview/run/draft behavior rather than adding a second chain runtime.
- **Artifacts/audit/session/schema**: `pam_artifacts` groups safe reference reads, structured artifact queries (`query-artifact`), audit reports, schema validation, and bounded session search/excerpts. Artifact link/excerpt granular tools remain advanced/full-mode helpers.
- **Operations/health**: `pam_doctor` groups read-only diagnostics for setup, registry, agents, storage, sessions, and workflows.

## Workflow compiler concept

`pam_flow` accepts either explicit TypeScript workflow source or natural language. Natural language requires a configured compiler adapter (`PAM_WORKFLOW_COMPILER_MODEL`), an explicit environment/test compiler response, or an injected test compiler; it no longer silently treats natural language as TypeScript. Successful compilation produces constrained TypeScript that uses PAM's existing flow SDK (`call`, `chain`, `parallel`, `loop`, `thread`, `fork`) and then passes through static validation before preview or approved execution.

Two output paths are planned:

1. **Ephemeral workflow**: compile, validate, preview, and optionally run a temporary workflow for one task. Natural-language `run` requires an explicit ephemeral approval or a matching preview hash from a prior preview.
2. **Durable composite draft**: generate a typed composite agent source file as a draft revision that must be approved before regular execution.

The compiler should favor concise, explainable plans; file-only references for large outputs; single-writer defaults; and parent-owned orchestration boundaries. The separate workflows extension remains an ad hoc/deprecated scratchpad during this slice; PAM does not delete it or couple compact evidence APIs to workflow internals until explicit removal criteria and bounded artifact producers exist.

## Tool-surface modes

- **compact**: register or advertise only the compact tools by default.
- **full**: expose current granular tools for migration/debugging.
- **both**: expose compact tools and retain granular tools with guidance that compact tools are preferred.

Rollout can start in `both` mode while tests and guidance settle, but compact v1 is the preferred contract and does not keep aliases for superseded compact action names.

## Rollout strategy

1. Document the compact API and mapping (this file).
2. Add facade schemas and service modules without changing the underlying runtime.
3. Register compact tools incrementally: jobs, run, registry enhancement, flow, doctor, artifacts.
4. Add TypeScript workflow context types, validation, preview, runner, compiler prompt, and durable draft support.
5. Add compact renderers and `/pam` command aliases.
6. Add smoke tests covering run, jobs, flow preview/run, artifacts, and compact progress.
7. Deprecate granular-tool-first guidance while keeping the tools available in full mode.

## Design notes from pi-subagents reference

- A single compressed tool can handle run, status, interrupt, resume, doctor, chain, and parallel actions, but PAM should split this into typed compact tools so schemas stay clear.
- `/run`, `/chain`, `/parallel`, background flags, per-step config, and file-only output show the desired ergonomics for `pam_run`, `pam_flow`, and `/pam` aliases.
- Async work should persist status, events, output logs, and enough fallback metadata for later diagnosis. PAM should map this to durable run/invocation/task records rather than temporary status files.
- Live progress should be compact by default with an expansion path for full detail.
- Child orchestration boundaries matter: compact PAM guidance should keep parent authority clear and avoid recursively exposing orchestration tools to child agents unless explicitly safe.
- Doctor diagnostics are read-only by default and cover registry, agent, workflow, policy, storage, runtime, daemon, sessions, artifacts, audit, and UI readiness.
