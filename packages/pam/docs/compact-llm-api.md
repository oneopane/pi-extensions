# PAM compact LLM API

PAM keeps its typed, durable runtime and adds a smaller intent-oriented tool surface for day-to-day LLM and human orchestration. The compact surface borrows the useful ergonomics from `pi-subagents`—one obvious run entry point, compressed job control, concise progress, file-only artifact pointers, command aliases, and doctor diagnostics—without replacing PAM's registry, policies, manifests, flow algebra, sessions, audit trail, or typed outputs.

## Compact tools

| Compact tool | Intent | Existing PAM mapping |
|---|---|---|
| `pam_run` | Run one typed/composite/durable agent, foreground or background. | `pam_run_typed`, `pam_run_composite`, `pam_call_agent`, `pam_spawn_agent`, plus `pam_await_agent` for blocking background completion. |
| `pam_jobs` | List, inspect, await, interrupt, and resume background work. | `pam_agent_status`, `pam_await_agent`, `pam_interrupt_agent`, `pam_resume_agent`, queue/status services, durable invocation/task records. |
| `pam_flow` | Draft, preview, or run TypeScript workflows from explicit code or natural language. | `createFlow`, composite agents, `pam_run_composite`, future workflow compiler/validator/runner modules. |
| `pam_registry_compact` | Reload, route, list, show, and validate typed definitions. | Existing `pam_registry`, `pam_reload_registry`, and list/show prompt/agent/policy tools. Create/edit/approve remain granular advanced tools. |
| `pam_doctor` | Read-only setup/runtime/agent/workflow diagnostics. | Registry snapshot, store/status projections, schema validation, session/runtime checks, durable event inspection. |
| `pam_artifacts` | Link/read refs, session/audit/schema/artifact helpers. | `pam_ref_read`, `pam_ref_validate`, `pam_artifact_query`, `pam_artifact`, `pam_audit`, `pam_schema_validate`, session search/excerpt tools. |

The compact tools should become the default guidance for LLMs. Existing granular tools remain available for advanced/full mode, explicit debugging, and backward compatibility.

## Mapping to current tool categories

- **Typed runtime execution**: `pam_run` fronts typed agent, composite, normal-session durable call, and spawn/await paths.
- **Background/control**: `pam_jobs` compresses lifecycle status, await, soft/hard interrupt, resume/follow-up, and queue visibility.
- **Registry/discovery/evolution**: `pam_registry_compact` is the compact registry surface for reload/route/list/show/validate. The older `pam_registry` plus create/edit/approve tools remain available in full/advanced mode.
- **Flow/composition**: `pam_flow` wraps TypeScript flow preview/run/draft behavior rather than adding a second chain runtime.
- **Artifacts/audit/session/schema**: `pam_artifacts` groups safe reference reads, structured artifact queries (`query-artifact`), audit reports, schema validation, and bounded session search/excerpts. Artifact link/excerpt granular tools remain advanced/full-mode helpers.
- **Operations/health**: `pam_doctor` groups read-only diagnostics for setup, registry, agents, storage, sessions, and workflows.

## Workflow compiler concept

`pam_flow` accepts either explicit TypeScript workflow source or natural language. Natural language requires a configured compiler adapter (`PAM_WORKFLOW_COMPILER_MODEL`), an explicit environment/test compiler response, or an injected test compiler; it no longer silently treats natural language as TypeScript. Successful compilation produces constrained TypeScript that uses PAM's existing flow SDK (`call`, `chain`, `parallel`, `loop`, `thread`, `fork`) and then passes through static validation before preview or approved execution.

Two output paths are planned:

1. **Ephemeral workflow**: compile, validate, preview, and optionally run a temporary workflow for one task. Natural-language `run` requires an explicit ephemeral approval or a matching preview hash from a prior preview.
2. **Durable composite draft**: generate a typed composite agent source file as a draft revision that must be approved before regular execution.

The compiler should favor concise, explainable plans; file-only references for large outputs; single-writer defaults; and parent-owned orchestration boundaries.

## Tool-surface modes

- **compact**: register or advertise only the compact tools by default.
- **full**: expose current granular tools for migration/debugging.
- **both**: expose compact tools and retain granular tools with guidance that compact tools are preferred.

Rollout should start in `both` mode to preserve compatibility, then move documentation and prompt snippets toward `compact` as smoke tests and migration guidance mature.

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
