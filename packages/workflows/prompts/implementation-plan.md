---
description: Write a standalone, workflow-ready implementation plan from the current design discussion
argument-hint: "<output path, Logseq page, or plan name> [extra constraints]"
---
Write a standalone, agent-executable and workflow-ready implementation plan for the design we have just discussed: $ARGUMENTS

Assume this command is invoked at the end of a design discussion, after a direction has been proposed. Use the conversation so far as the primary design context, then research enough repository context to turn that design into a credible, executable plan.

Do not start implementation work. Your job is to create or update the requested plan document only.

## Output target rules

1. If the user provides a normal filesystem path, write or update that file.
2. If the user provides no output path, propose a sensible path under `docs/plans/` and write the plan there unless the request clearly asks for chat-only output.
3. If the user asks for Logseq output, names a Logseq page, says "in Logseq", or provides `logseq:`/`page:`/`journal:` style arguments, use the Logseq extension workflow instead of direct file writes:
   - Read `packages/logseq/AGENTS.md` and `packages/logseq/skills/logseq/SKILL.md` before writing.
   - Resolve the graph with `logseq_graph_info` when ambiguous.
   - Use `logseq_edit` to preview a supported page/journal mutation, review its dry run, then use `logseq_apply_dry_run`; do not use direct `write`, `edit`, or mutating shell commands inside a Logseq graph root.
   - `logseq_edit` is always dry-run first. Apply only the immediately reviewed dry-run ID and only when the user clearly authorized the exact page/journal target.
   - Format the plan as Logseq-friendly Markdown blocks: preserve headings, use bullets/checklists for nested material, avoid YAML frontmatter unless the user explicitly wants a Markdown file exported into Logseq. For Logseq pages, represent frontmatter fields as top-level Logseq properties such as `plan::`, `status::`, `owner::`, `last-updated::`, `validation::`, `default-vcs:: jj`, and `workflow-ready:: true`.
   - Include Logseq-safe links/backlinks only when known; do not invent graph page names.

## Adaptive execution guidance

Plans that delegate through `workflow` must classify objectives by ambiguity, novelty, blast radius, reversibility, security/privacy, concurrency/lifecycle behavior, persistence compatibility, validation strength, tool authority, and edit ownership. File count alone is not risk.

Use only the runtime-enforceable workflow fields: `model`, `thinkingLevel` (`off | minimal | low | medium | high | xhigh`), descriptive `executionProfile`, and `mode` (`read | verify | write`). Do not emit `tools`, `requiredTools`, raw tool-name allowlists, or extension-tool bypasses. If an objective needs an extension capability, record a **catalog requirement ID** separately in plan metadata and require preflight proof that the host's versioned profile/catalog maps it to an available tool classified for the selected mode. Unknown, unavailable, unclassified, or mode-denied requirements are stop conditions; they must never be silently omitted. Generated scripts select the approved profile/mode but do not pass requirement IDs as public agent options. `read` has a complete read session surface, `verify` adds Bash (and is not a non-mutating sandbox), and `write` has the coding surface. Omit mode only for documented legacy compatibility, never as a safety boundary. Workflow-created subagents never receive recursive `workflow` access, and discovered skills are instructions only—they cannot grant denied tools.

Recommended command-layer profiles: `fast-scout` (Sol/low/read), `manifest-extraction` (Sol/medium/read), `balanced-implementation` (Terra/medium/write), `deep-implementation` (Luna/high/write), `test-validation` (Terra/low or medium/verify), `semantic-review` (Luna/high/read), `adaptive-repair` (Terra/high/write), and `result-synthesis` (Terra/medium/read). These mappings are generated-script recommendations, not runtime task inference. Escalate only demonstrated semantic ambiguity; do not escalate auth, infrastructure, tool-policy, ownership, or ordinary test failures.

Every objective/phase report must distinguish requested settings from effective session evidence: requested and selected model/thinking/profile/mode, catalog requirement IDs, sorted effective tool names, tool-policy/environment fingerprint, selection rationale, and any command-owned escalation rationale. A resolution failure is reported before claiming a started agent. Never persist hidden reasoning; duration/status/outcome may be reported, while provider usage is reported only when reliably available.

For every phase, specify a bounded repair protocol: permit at most one ordinary/mechanical repair and at most one separately justified semantic repair, rerunning independent validation after each. Treat auth, provider/network, dependency/tooling, source-policy, ownership, unsupported-runtime, or repeated-validation failures as stop-and-report conditions rather than repair/escalation triggers. Record the failure cause, repair classification, changed files, and exact validation result in the phase report.

## Plan requirements

1. Start filesystem Markdown plans with YAML frontmatter containing:
   - `plan`
   - `status`
   - `owner`
   - `last-updated`
   - `validation`
   - `default-vcs: jj`
   - `workflow-ready: true`
2. For Logseq pages, start with equivalent Logseq properties instead of YAML frontmatter unless explicitly exporting a Markdown file.
3. Start the body with a concise framing paragraph that states assumptions and baseline prerequisites.
4. Include a "Before starting" reading list of required docs, spike records, source files, or plans.
5. State the architectural/product claim the plan is meant to prove, using a block quote when helpful.
6. Include an "Agent execution rules" section. At minimum:
   - state that implementation should be run through phase-scoped workflows when the plan will be consumed by `/workflow-implement-plan`;
   - state that the primary agent/session is the orchestrator: it launches workflows, reviews phase reports, asks for approvals, performs phase-level Jujutsu commits after validation, and decides whether to continue or stop;
   - state that substantive work happens inside workflows: research, file edits, validation, review, failure analysis, repair loops, and synthesis;
   - execute file-changing implementation steps in dependency order within each phase unless dependencies explicitly allow parallel work;
   - parallelize only read-only research, review, validation analysis, or implementation steps with explicitly disjoint edit scopes;
   - do not begin a dependent step or phase until prerequisite acceptance criteria pass or are explicitly deferred;
   - after each step, run validation, update relevant docs when status/risk/milestone distance changes, add spike/decision records for architectural decisions, and inspect `jj status`;
   - after each phase passes validation, have the primary orchestrator inspect `jj status`, review the diff, commit the phase with Jujutsu, and start the next phase from a clean/fresh working change;
   - do not let workflow subagents commit, do not commit mid-phase, and do not move to the next phase before the current phase is validated and committed;
   - stop if validation fails after the planned repair loop and report the failure before continuing.
7. Include a "Ground rule for every step and phase" section with validation commands, documentation-update expectations, independent validation-agent expectations, repair-loop expectations, phase report expectations, and Jujutsu phase-commit expectations appropriate for this repo.
8. Include a "Confirmed implementation decisions" section when decisions are known; otherwise include a short "Open decisions to resolve first" section.
9. Include a "Forbidden shortcuts" section listing specific shortcuts agents must not take, including workflow subagents committing, skipping independent validation, or collapsing all phases into one unreviewable implementation run.
10. Include a resumable "Step checklist" table with columns:
    - `Step`
    - `Objective ID`
    - `Status`
    - `Depends on`
    - `Parallel safe?`
    - `Edit scope`
    - `Primary outputs`
11. Include a mandatory `## Phase execution groups` section designed for `/workflow-implement-plan`. It must contain a table with columns:
    - `Phase`
    - `Steps`
    - `Workflow role`
    - `Commit gate`
    - `Suggested commit message`
    Each phase should group related dependent steps into one workflow-sized unit. The phase description must state that the phase workflow implements the phase, invokes an independent validation agent, loops through repair if validation fails, and returns a phase report. The primary orchestrator then performs the Jujutsu commit before launching the next phase.
12. Group numbered steps under phase headings. Use explicit phase headings even for small plans, for example:
    - `## Phase 0 — Baseline and decisions`
    - `## Phase 1 — Contracts and storage`
    - `## Phase 2 — Services`
    - `## Phase 3 — Client/UI`
    - `## Phase 4 — E2E and acceptance`
13. Use numbered implementation steps with this exact structure:
    - `# Step N — Title`
    - `## Objective ID`
    - `## Description`
    - `## Dependencies`
    - `## Parallelization and edit-safety`
    - `## Inputs / files to read`
    - `## Outputs / files to change`
    - `## Decision context`
    - `## Recommendation`
    - `## Execution steps`
    - `## Acceptance criteria`
    - `## Stop conditions`
    - `## Validation evidence`
14. Make each step independently reviewable and ordered so earlier steps de-risk later steps.
15. For each step, name concrete files/modules/docs to read or edit when known.
16. Include validation expectations in acceptance criteria and validation evidence, usually `bun run typecheck` and `bun run test` unless the repo context says otherwise.

## Dynamic workflow metadata

Include a top-level `## Dynamic workflow metadata` section designed for conversion by `/workflow-from-plan` into a `pi-dynamic-workflows` JavaScript workflow:

- `execution-mode`: choose one of `sequential-implementation`, `sequential-implementation-with-parallel-research`, `parallel-readonly-analysis`, or `parallel-disjoint-implementation`.
- `recommended-workflow-name`: snake_case workflow name.
- `requires-approval-before-execution`: `true` unless the user explicitly authorized implementation.
- `phase-execution-model`: describe the intended `/workflow-implement-plan` runtime model, normally `one workflow per phase, with implementation agent(s), independent validation agent(s), repair loop, phase report, and primary-orchestrator Jujutsu commit before the next phase`.
- `phase-groups`: bullet list mapping each phase to objective IDs or step numbers.
- `parallel-safe-work`: bullet list of work categories or objective IDs that may run concurrently.
- `parallel-unsafe-work`: bullet list of work categories or objective IDs that must be serialized.
- `global-validation`: commands to run at the end.
- `global-stop-conditions`: conditions that stop the workflow.

Include `### Workflow objective manifest` under `## Dynamic workflow metadata` as a Markdown table with exactly these columns:

- `Objective ID`
- `Step`
- `Phase`
- `Depends on`
- `Files to read`
- `Files to change`
- `Validation`
- `Parallel safe?`
- `Stop conditions`

Include `### Workflow conversion notes` with guidance for `/workflow-from-plan`:

- what should become the initial manifest-extraction subagent;
- how to split the plan into phase workflow runs for `/workflow-implement-plan`;
- what can be researched with `parallel(...)`;
- what must be implemented with a sequential `for ... of` loop inside each phase workflow;
- what the independent validation subagent must check for each phase;
- when the repair loop should run and when it should stop;
- what final synthesis/validation agent must check;
- that workflow subagents must not commit and that Jujutsu commits are performed only by the primary orchestrator after successful phase validation;
- whether the resulting workflow should write files or only produce a script for review.

## Ralph workflow metadata

Include a top-level `## Ralph workflow metadata` section for plans that may be processed by Ralph Wiggum v3. This section is a human-readable export aid; Ralph v3 canonical state is structured JSON under `.ralph/<work-id>/`, not parsed Markdown.

Include `### Suggested workflow config` with `mode: research-plan-execute`, approval policy, fresh-session execution expectation, phase checkpoint guidance, phase commit policy, and max-iteration/checkpoint guidance when useful.

Assign stable unique objective IDs for every implementation step/subtask. Prefer lowercase kebab-case IDs such as `step-3-storage-schema` that will not change if wording is lightly edited.

Include `### Objective/context seed` as a Markdown table with exactly these columns:

- `Objective ID`
- `Order-1 files/ranges`
- `Order-2 files`
- `Validation`
- `Stop conditions`

`Order-1 files/ranges` are files Ralph should inline into fresh-session packets when converted into canonical context entries. Use `path:start-end` ranges when whole files are unnecessary; use comma-separated refs when several files are needed. `Order-2 files` are potentially relevant files Ralph should list but not inline.

## Per-step guidance

- `Dependencies` should identify prior steps, decisions, schemas, or test harnesses required before starting.
- `Parallelization and edit-safety` should say whether the step is read-only, serialized, or safe to run concurrently because edit scopes are disjoint.
- `Inputs / files to read` should list exact context files.
- `Outputs / files to change` should list likely target files/modules/docs.
- `Stop conditions` should tell an agent when to pause and ask before continuing, especially when scope, ownership, protocol shape, storage model, Logseq graph target, or test tier changes.
- `Validation evidence` should be a fill-in checklist for the executing agent, including validation command pass/fail, skipped tests, important diffs, `jj status`, and decision records created.

## Style requirements

- Be explicit about ownership boundaries and deferrals.
- Prefer deterministic spikes and fake/test harness coverage before production-like integration.
- Avoid vague mega-steps; split protocol, reducer/store, storage, services, HTTP/WS, TUI, tests, E2E, and acceptance closure where relevant.
- Keep scope boundaries visible: what is in the milestone, what is deferred, and what must not accidentally be introduced.
- Include allowed/forbidden shortcuts where they reduce accidental scope creep.
- Use repository terminology and paths exactly.
- If important context is missing, ask focused questions before writing the final plan.

## Required ending sections

End with:

- `## Suggested implementation order summary`
- `## Agent prompt for phased execution`
- `## Agent prompt for dynamic workflow execution`
- `## Non-goals`
- `## Risks and gates` as a Markdown table
- `## Acceptance matrix` as a Markdown table with Requirement, Evidence, and Status columns.
