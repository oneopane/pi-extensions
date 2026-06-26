---
name: pam-orchestration
description: Use when operating Persistent Agent Mesh (PAM) typed agents and durable programs, including registry reloads, guided runs, manifests, policy checks, draft revision approval, durable feedback, replay, and debugging PAM run/task/invocation/program state.
---

# PAM Orchestration

Use this skill when a user asks to run, debug, inspect, design, or govern PAM agents or durable PAM programs.

## Operating principles

- Prefer the compact PAM tools for normal work: `pam_run` for one agent/composite, `pam_scratchpad` for ad hoc multi-step scratch orchestration in explicit constrained TypeScript, `pam_flow` for generated/reusable TypeScript workflow preview/run/draft work, `pam_jobs` for background `list|show|await|logs|cancel|reconcile`, `pam_registry`/`pam_registry_compact` for definitions and optional starter-pack installs, `pam_doctor` for evidence-backed diagnostics, and `pam_artifacts` for refs/audit/schema/session evidence including read-only `run-evidence`. Use granular tools only when the user needs advanced exact control or debugging. `pam_jobs cancel` is best-effort and does not roll back completed side effects; live resume/steering remains granular advanced behavior.
- Choose the right abstraction before creating anything: typed agents are reusable persona/capability definitions with typed I/O; programs are orchestration logic such as loops, fanout, review/test cycles, Ralph-like iterations, or RLM workspaces.
- Prefer `pam_scratchpad` for one-off scratch orchestration and durable programs/standard behaviors for reusable/custom iterative loops. Do not create a temporary typed agent for one-off loop control unless the artifact is genuinely a reusable agent capability. Do not couple PAM evidence collection to workflow-package internals.
- Prefer typed, role-neutral agents from the PAM registry when the task is to invoke or define an agent capability; do not invent semantic roles like `worker` unless the registry defines them. The packaged `starter` pack can explicitly install userspace `scout`/`planner`/`worker`/`reviewer`/`implement-with-review` definitions into `.pi/pam`, but those roles are not PAM core semantics or built-ins.
- Keep typed agent definitions distinct from durable agent instances/sessions: registry tools (`pam_list_agents`, `pam_show_agent`) describe schemas and defaults; `pam_agents` describes active session bindings. Keep both distinct from ProgramRun/NodeRun execution objects, which are inspected with refs like `programRun:<id>`.
- Do not browse or enumerate all agents by default. If the user or workflow already names an agent, run that agent directly and inspect only the minimum schema/detail needed for validation or debugging.
- Before running an unfamiliar or ambiguous agent, call `pam_registry_compact` (`action: "route"`/`"show"`) or `/pam route` and inspect the agent schema/defaults; skip this for familiar, explicitly named agents when the input is already valid.
- Use `pam_run` for schema-validated single-target calls when possible. Use `pam_run_typed`/`pam_call_agent` only for advanced exact control; when using `pam_call_agent` for scout/fan-out/investigation work, prefer fresh invocations/sessions (`target: "new"`) over implicit reuse.
- Use `/pam run [agent]` when a human-guided editor flow is better.
- Keep live model/tool side effects explicit. For validation or dry-run checks, prefer `mode: "dry-run"` or a safe fixture.
- Treat invocation manifests as execution witnesses: inspect them with `/pam manifest <id>` and explain policy with `/pam policy explain manifest:<id>` (legacy alias: `/pam explain-policy <ref>`). Use `pam_artifacts action=run-evidence` for bounded read-only evidence refs by `runId`, `invocationId`, `taskId`, or `backgroundId`; it summarizes existing state and does not create VCS snapshots or copy workflow artifacts.
- Respect policy and tool restrictions. If a run is blocked or output-invalid, inspect the relevant run/invocation before retrying.
- Draft revisions require approval before normal execution. Use `/pam inspect revision:<id>` or `pam_approve_agent_revision` only after reviewing provenance and rationale.
- Record durable feedback with `feedback_record` when users provide process notes, decisions, lessons, or protocol issues.

## Common workflows

### Run a typed agent

1. If the agent is explicitly named and the input shape is known, run it directly; do not list all agents first.
2. `pam_reload_registry` only if registry state may be stale, the agent is unfamiliar, or validation fails.
3. `pam_show_agent` only when schema/defaults are needed to construct or debug the input.
4. Use `pam_run` with structured input, or `/pam run <agent>` for guided editing. Use `pam_run_typed` only when you need the granular typed tool explicitly. If `/pam run <text>` is freeform or ambiguous, route/clarify instead of treating the first word as a target.
5. For independent scout/fan-out work that requires `pam_call_agent`, set `target: "new"` unless the user explicitly asks to reuse an existing session.
6. Inspect the resulting run with `/pam inspect run:<runId>` and manifest with `/pam manifest <invocationId>`.

### Debug a failed or invalid run

1. Start with `/pam inspect run:<runId>`.
2. Classify the failure before retrying: `output_invalid` means the model/tool result failed the declared output schema or missed `pam_final_output`; `failed` usually indicates runtime/session/tool/policy failure.
3. Use `/pam topology <ref>`, `/pam timeline <ref>`, and `/pam lineage <ref>` to identify failed or blocked nodes.
4. Inspect `invocation:<id>` and `manifest:<id>` for structured output, prompt, model, tools, policy, target session behavior, and replay eligibility.
5. Use `/pam policy explain <ref>` when policy or gate behavior is involved.
6. Replay only if the manifest is replayable and the user agrees to side effects.

### Design or revise an agent

1. First confirm that the requested artifact is an agent capability, not an orchestration program. If the user wants a loop, fanout, review/test cycle, or one-off controller, prefer a program path instead.
2. Review existing agents with `pam_list_agents` and `pam_show_agent`.
3. Create or edit drafts with `pam_create_agent` / `pam_edit_agent`.
4. Inspect `revision:<id>` and approve only after user confirmation.
5. Capture rationale and durable decisions with `feedback_record`.

### Run ad hoc scratch orchestration

1. Use `pam_scratchpad action=preview` for explicit TypeScript `export default async function run(ctx)` when the work needs multiple PAM calls but is not yet reusable.
2. Prefer existing registry/freeform PAM targets when they already fit. When the scratchpad needs a one-off capability, use `ctx.defineAgent(id, { instructions, policy?, model?, outputSchema? })` or the one-shot `ctx.agent({ id, instructions, ... }, input)` form; these create scratchpad-local PAM-backed inline agents and keep default policy `read-only` unless the tool, inline definition, or call sets a different policy.
3. Use `ctx.phase`, `ctx.log`, and `ctx.evidence` for durable observations with summaries and refs. Do not embed raw large outputs; store artifact/context/rawOutput refs.
4. Run with `previewHash` when you want to enforce that the reviewed source is the executed source.
5. Promote repeated scratchpad logic or inline agents to a typed composite agent, trusted program, starter pack, or future Flow IR rather than keeping ad hoc definitions forever.

### Design, run, or inspect a durable program

1. Use programs for orchestration: loops, multi-agent fanout, planner/implementer/reviewer/tester cycles, Ralph-like loops, RLM workspaces, checkpointed work, or long-running flows that need `ProgramRun` observability.
2. Prefer Flow IR for generated/declarative programs and trusted TypeScript only for explicit trusted-local code.
3. Discover programs with `/pam registry programs`, `/pam registry show program <id>`, and `/pam browse program`.
4. Run programs with `/pam run program <id>` or `/pam run program --path .pi/pam/programs/name.flow.json|name.ts`; TypeScript execution must show trusted-local confirmation.
5. Inspect execution with `/pam inspect programRun:<id>`, `/pam topology programRun:<id>`, `/pam timeline programRun:<id>`, and `/pam monitor programRun:<id>`.
6. Resume stored child conversations with `/pam resume invocation:<id>|agentSessionBinding:<id>|programRun:<id> <message>` only when a normal Pi session binding is available and safe. Active steering remains deferred.
7. Record requested UX/runtime gaps with `feedback_record`, especially hardened live monitor streaming and pause/steer/jump-in continuation.

## Useful commands

- `/pam` — attention/object palette
- `/pam search <query>` and `/pam browse <type>` — find objects
- `/pam inspect <ref>` — universal object inspector
- `/pam run [agent]` — guided agent run wizard
- `/pam run program <id|--path path>` — run a standard, Flow IR, or explicitly trusted local TypeScript program
- `/pam registry programs` and `/pam registry show program <id>` — discover program definitions
- `/pam action` — action runner foundation for common operations
- `/pam manifest <id>` — inspect execution witness
- `/pam replay <manifest>` — replay if eligible
- `/pam topology|timeline|lineage <ref>` and `/pam monitor <ref>` — graph/time/provenance/monitor views, including `programRun:<id>` where available
- `/pam policy explain <ref>` or legacy `/pam explain-policy <ref>` — policy trace
- `/pam registry reload|agents|prompts|policies|show agent|show prompt|show policy|approve ...` — typed definition registry operations. Use `/pam registry reload` after adding trusted local definitions; use `/pam agents` and `/pam policies` as discovery aliases. Use compact `pam_registry_compact action=list-starter-packs|install-starter-pack` only when the project explicitly wants optional starter userspace templates.
- `/pam fb note|decision|list|annotate|find-session|think|protocol|iteration|oracle|parallel ...` — durable feedback and self-improvement records. Prefer this namespace over legacy `/pam improve`, `/pam annotate`, `/pam protocol`, `/pam session-find`, and `/pam think` aliases.
- `pam_scratchpad` for previewing/running explicit constrained TypeScript scratch orchestration over existing PAM targets.
- `pam_artifacts` for compact `read-ref`, `validate-ref`, `query-artifact`, `audit`, `schema-validate`, `session-search`, `session-excerpt`, and read-only `run-evidence`; use `/pam audit ...`, `/pam artifact link|excerpt ...`, and `/pam schema validate ...` as granular advanced helpers.
- `/pam jobs [list|show|await|logs|cancel|reconcile]`, `/pam latest [run|invocation|manifest]`, `/pam failures`, `/pam inbox [read|ack]`, and `/pam doctor` — compact debugging/lifecycle helpers. `/pam interrupt <ref>` and `/pam resume <ref> <message>` are granular advanced helpers outside the compact MVP lifecycle.
- `/pam help [command]` — discover usage, flags, refs, examples, and aliases; useful topics include `refs`, `fb note`, `registry reload`, `audit gates`, `artifact excerpt`, `inbox read`, `interrupt`, and `resume`.
