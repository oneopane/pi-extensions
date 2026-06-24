---
description: Write a standalone, workflow-ready implementation plan into Logseq from the current design discussion
argument-hint: "<page title | journal:YYYY-MM-DD | logseq:page> [extra constraints]"
---
Write a standalone, agent-executable and workflow-ready implementation plan for the design we have just discussed, and write it into Logseq: $ARGUMENTS

Assume this command is invoked at the end of a design discussion, after a direction has been proposed. Use the conversation so far as the primary design context, then research enough repository context to turn that design into a credible, executable plan.

Do not start implementation work. Your job is to create or update the requested Logseq page or journal entry only.

## Required Logseq workflow

1. Read `packages/logseq/AGENTS.md` and `packages/logseq/skills/logseq/SKILL.md` before writing.
2. Resolve the graph with `logseq_graph_info` when the graph root is not explicit.
3. Use only `logseq_*` mutation tools for Logseq writes. Do not use `write`, `edit`, or mutating shell commands inside a Logseq graph root.
4. Prefer `dryRun: true` before create/append/update unless the user clearly authorized the exact page or journal target.
5. If the requested target is a page, use `logseq_create_page` for a new page or `logseq_append_to_page` for an existing page.
6. If the requested target is a journal, use `logseq_append_to_journal`.
7. If the user provides no Logseq target, propose a sensible page title such as `Implementation plan/<topic>` and ask one focused confirmation question unless the request clearly authorizes you to choose.
8. If target ambiguity remains, ask one focused question before writing.
9. After writing, report the graph root, page/journal target, whether a dry run was performed, and the mutation tool used.

## Logseq formatting rules

- Use Logseq properties instead of YAML frontmatter:
  - `plan:: <title>`
  - `status:: draft`
  - `owner:: <owner or TBD>`
  - `last-updated:: <YYYY-MM-DD>`
  - `validation:: <commands or TBD>`
  - `default-vcs:: jj`
  - `workflow-ready:: true`
- Preserve Markdown headings in block text where useful, but prefer nested bullets/checklists for detailed sections.
- Use Logseq-friendly Markdown blocks. Append tools accept nested block structures; use them when it improves readability.
- Keep tables only when they materially improve scanability; Logseq handles simple Markdown tables, but deeply nested lists are often easier to edit.
- Do not invent page links/backlinks. Use `[[Page]]` links only for known graph pages or user-provided page names.
- Include stable objective IDs as plain text so Ralph/workflow tooling can extract them later.
- Avoid YAML frontmatter unless the user explicitly asks for a Markdown-file export into Logseq.

## Plan requirements

1. Start the Logseq content with equivalent Logseq properties instead of YAML frontmatter unless explicitly exporting a Markdown file:
   - `plan::`
   - `status::`
   - `owner::`
   - `last-updated::`
   - `validation::`
   - `default-vcs:: jj`
   - `workflow-ready:: true`
2. Start the body with a concise framing paragraph that states assumptions and baseline prerequisites.
3. Include a "Before starting" reading list of required docs, spike records, source files, or plans.
4. State the architectural/product claim the plan is meant to prove, using a block quote when helpful.
5. Include an "Agent execution rules" section. At minimum:
   - execute file-changing implementation steps in dependency order unless dependencies explicitly allow parallel work;
   - parallelize only read-only research, review, validation analysis, or implementation steps with explicitly disjoint edit scopes;
   - do not begin a dependent step until prerequisite acceptance criteria pass or are explicitly deferred;
   - after each step, run validation, update relevant docs when status/risk/milestone distance changes, add spike/decision records for architectural decisions, and inspect `jj status`;
   - do not commit unless explicitly asked;
   - stop if validation fails and report the failure before continuing.
6. Include a "Ground rule for every step" section with validation commands and documentation-update expectations appropriate for this repo.
7. Include a "Confirmed implementation decisions" section when decisions are known; otherwise include a short "Open decisions to resolve first" section.
8. Include a "Forbidden shortcuts" section listing specific shortcuts agents must not take.
9. Include a resumable "Step checklist" table with columns:
   - `Step`
   - `Objective ID`
   - `Status`
   - `Depends on`
   - `Parallel safe?`
   - `Edit scope`
   - `Primary outputs`
10. Group steps under phase headings when useful, for example:
    - `## Phase 0 — Baseline and decisions`
    - `## Phase 1 — Contracts and storage`
    - `## Phase 2 — Services`
    - `## Phase 3 — Client/UI`
    - `## Phase 4 — E2E and acceptance`
11. Use numbered implementation steps with this exact structure:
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
12. Make each step independently reviewable and ordered so earlier steps de-risk later steps.
13. For each step, name concrete files/modules/docs to read or edit when known.
14. Include validation expectations in acceptance criteria and validation evidence, usually `bun run typecheck` and `bun run test` unless the repo context says otherwise.

## Dynamic workflow metadata

Include a top-level `## Dynamic workflow metadata` section designed for conversion by `/workflow-from-plan` into a `pi-dynamic-workflows` JavaScript workflow:

- `execution-mode`: choose one of `sequential-implementation`, `sequential-implementation-with-parallel-research`, `parallel-readonly-analysis`, or `parallel-disjoint-implementation`.
- `recommended-workflow-name`: snake_case workflow name.
- `requires-approval-before-execution`: `true` unless the user explicitly authorized implementation.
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
- what can be researched with `parallel(...)`;
- what must be implemented with a sequential `for ... of` loop;
- what final synthesis/validation agent must check;
- whether the resulting workflow should write files or only produce a script for review.

## Ralph workflow metadata

Include a top-level `## Ralph workflow metadata` section for plans that may be processed by Ralph Wiggum v3. This section is a human-readable export aid; Ralph v3 canonical state is structured JSON under `.ralph/<work-id>/`, not parsed Markdown.

Include `### Suggested workflow config` with `mode: research-plan-execute`, approval policy, fresh-session execution expectation, and max-iteration/checkpoint guidance when useful.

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
