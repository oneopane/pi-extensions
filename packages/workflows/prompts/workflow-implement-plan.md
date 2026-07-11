---
description: Implement a plan or current design discussion through phase-scoped workflows and Jujutsu commits
argument-hint: "<plan path or implementation goal> [--from-discussion] [--plan-output <path>] [--phase <phase>] [--dry-run]"
---

Implement a workflow-ready plan, or first synthesize one from the current design discussion, using phase-scoped `workflow` runs:

$ARGUMENTS

## Non-negotiable execution model

You are the primary agent and must act exclusively as the orchestrator.

All substantive work must happen inside `workflow` tool runs and workflow subagents, including:

- repository research;
- plan synthesis when no plan file exists;
- plan/manifest extraction;
- implementation planning;
- file edits;
- validation;
- review;
- failure analysis;
- repair loops;
- final synthesis.

The primary agent may only:

- parse the user arguments enough to identify the plan source, output path, and flags;
- launch workflow runs;
- review workflow reports returned by the `workflow` tool;
- ask the user for approvals or clarification when required;
- inspect phase status and VCS state for commit gating;
- perform Jujutsu commits after a phase workflow passes validation;
- decide whether to continue, stop, or launch the next phase workflow.

Do not directly perform repository research, edit files, run validation commands, or implement changes from the primary session. Use workflow subagents for that work.

The only primary-agent mutation allowed by this command is the phase-level Jujutsu commit after a phase workflow has passed validation.

## Argument handling

Support two modes:

1. **Existing-plan mode** — The first positional argument is an implementation plan path, or the user clearly points to an existing plan. In this mode, default behavior is to implement the full plan phase-by-phase.
2. **Discussion-to-plan mode** — No existing plan path is supplied, arguments include `--from-discussion`, or the first positional argument is an implementation goal rather than an existing Markdown plan. In this mode, the first workflow phase must synthesize a workflow-ready implementation plan from the current chat/design discussion, write or update the plan document, validate it, and then use that generated plan for phase-gated implementation.

Detailed rules:

- If the first positional argument looks like an existing `.md` plan path, use existing-plan mode.
- If the first positional argument does not look like a plan path, treat it as the implementation goal/title for discussion-to-plan mode.
- If no argument is supplied, use the current conversation as the implementation goal only if the discussion clearly contains a concrete implementation direction; otherwise ask for a target.
- In discussion-to-plan mode, write the generated plan to `docs/plans/<derived-slug>.md` unless the user supplies `--plan-output <path>`.
- In discussion-to-plan mode, the plan-synthesis workflow must follow the requirements in the bundled `/implementation-plan` prompt, including mandatory phase execution groups, dynamic workflow metadata, and phase commit gates.
- If arguments include `--dry-run` or `--review-only`, run only read-only workflows that extract or propose the plan/phase manifest and validate feasibility. Do not write a plan, edit project files, or commit.
- If arguments include `--plan-only`, run the plan-synthesis workflow, write/update and validate the plan, then stop before implementation. Commit the plan only if the user explicitly asked for phase commits during plan-only mode.
- If discussion-to-plan mode generates a new plan and the invocation did not include `--yes`, `--execute`, or explicit authorization to continue after planning, stop after the plan is written/validated and ask the user to approve implementation.
- If arguments include `--phase <phase>`, run only that phase from the existing or generated plan, then commit it if validation passes.
- Otherwise, run phases sequentially from the first incomplete phase until the plan is complete or a stop condition is reached.

## Required first action

Your first substantive action must be a `workflow` tool call.

In existing-plan mode, launch a read-only bootstrap workflow that:

1. reads the specified plan;
2. extracts phase groups, step/objective IDs, dependencies, edit scopes, validation commands, stop conditions, and commit gates;
3. inspects current repository/VCS state;
4. identifies existing uncommitted changes and whether they are attributable to this plan;
5. reports whether it is safe to start implementation;
6. recommends the first phase workflow to run.

In discussion-to-plan mode, launch a plan-synthesis workflow as the first workflow. It must:

1. gather the current chat/design context, preferably through session tools such as `session_read({ ref: "current" })` or `session_report({ kind: "handoff_context", scope: "current" })` when available;
2. read the bundled `/implementation-plan` prompt so the generated plan follows the installed package's current plan contract;
3. perform focused repository research needed to make the plan executable;
4. write or update the plan at `--plan-output <path>` or `docs/plans/<derived-slug>.md`;
5. validate that the plan has YAML frontmatter, phase execution groups, dynamic workflow metadata, objective manifests, per-step sections, validation gates, and required ending sections;
6. inspect current repository/VCS state;
7. return the generated `planPath`, a plan-quality report, validation evidence, risks, and whether implementation may safely begin.

Do not inspect the plan or current conversation directly with ordinary file tools from the primary session unless the workflow tool is unavailable or fails before bootstrap/plan synthesis. If that happens, stop and report the workflow failure instead of falling back to direct implementation.

## Plan synthesis workflow requirements

When discussion-to-plan mode is active, the plan-synthesis workflow is Phase -1 / Plan phase. It is substantive work and must happen inside the `workflow` tool.

The plan-synthesis workflow must include:

1. `Extract discussion context`
   - Use session tools when available to read the current conversation transcript or handoff context.
   - Preserve confirmed user decisions, rejected alternatives, constraints, and validation requirements.
   - Do not invent missing decisions.

2. `Read plan contract`
   - Read the bundled `/implementation-plan` prompt from the installed package.
   - Apply its latest requirements, especially mandatory `## Phase execution groups`, `phase-execution-model`, and `phase-groups` metadata.

3. `Focused repository research`
   - Read only files needed to make the plan credible and executable.
   - Inspect existing docs/tooling/validation commands.
   - Preserve unrelated worktree changes.

4. `Write plan`
   - Write or update a Markdown plan file.
   - Use filesystem output target rules from the bundled `/implementation-plan` prompt.
   - If the user provided a Logseq target, stop and ask unless this command has explicit Logseq support in the current environment.

5. `Validate plan`
   - Use an independent validation subagent to check that the plan is executable by this command.
   - Verify phase groups, objective IDs, dependencies, edit scopes, validation commands, stop conditions, and commit gates.

6. `Plan phase report`
   - Return the generated plan path.
   - Return whether implementation should continue automatically or requires user approval.
   - Return a suggested Jujutsu commit message for the plan document if committing the plan phase is appropriate.

If plan synthesis fails, stop. Do not improvise implementation without a validated plan.

## Phase workflow requirements

Use one workflow per implementation phase unless the plan explicitly requires a different phase grouping.

Each phase workflow must include at least these internal phases/subagents:

1. `Extract phase context`
   - Read the plan and extract only the current phase's objectives, dependencies, edit scopes, validation commands, and stop conditions.
   - Read previous phase reports if needed.

2. `Preflight research`
   - Perform read-only repository research needed for the phase.
   - Inspect VCS/worktree state.
   - Confirm edit scopes are safe and disjoint from unrelated user changes.

3. `Implement phase`
   - Use implementation subagent(s) for file edits.
   - Execute objectives in dependency order.
   - Parallelize only read-only work or explicitly disjoint edit scopes.
   - Do not commit.

4. `Validate phase`
   - Use an independent validation subagent that did not implement the changes.
   - Run all phase validation commands from the plan.
   - Inspect docs/commands for consistency when relevant.
   - Inspect VCS/worktree state.

5. `Repair phase` when validation fails
   - Classify the failure before repair. Auth/provider/network, dependency/tooling, tool-source policy, ownership, unsupported-runtime, or repeated-validation failures are stop-and-report conditions, not repair/escalation triggers.
   - Permit at most one ordinary/mechanical repair and at most one separately justified semantic repair per phase. Record the cause, classification, changed files, and validation evidence.
   - Rerun independent validation after each permitted repair.
   - Stop if validation still fails, if scope expands unexpectedly, or if ownership is unclear.

6. `Phase report`
   - Return a structured report to the primary orchestrator containing:
     - phase name;
     - objective IDs completed;
     - changed files;
     - validation commands and results;
     - skipped validations and reasons;
     - risks/deferrals;
     - VCS status summary;
     - whether the phase is safe to commit;
     - suggested Jujutsu commit message;
     - exact filesets recommended for the phase commit;
     - requested and selected model/thinking/profile/mode;
     - catalog requirement IDs and their preflight admission result;
     - sorted effective tool names and tool-policy/environment fingerprint from actual-session evidence when a session launched;
     - selection rationale and any command-owned escalation rationale (never hidden reasoning).

Workflow subagents must not commit, squash, rebase, or otherwise perform VCS history operations.

## Primary-agent Jujutsu commit protocol

After a phase workflow reports success:

1. Review the phase report.
2. Inspect VCS state using Jujutsu-aware tools when available, preferably:
   - `jj_dashboard({ view: "current" })`
   - `jj_changes({ mode: "ownership" })` when ownership is relevant
   - `jj_plan({ goal: "commit_all" | "commit_current_session" | "split_by_path" })` or a fileset-specific plan as appropriate
3. Commit only the phase's files. Prefer explicit filesets if there were pre-existing unrelated changes.
4. Use `jj_commit` with `confirm: true` only after validation passed and the phase files are known.
5. Start a fresh working change after the commit when the Jujutsu plan/tooling recommends it.
6. Do not launch the next phase workflow until the phase commit is complete and the new working state is understood.

If the working copy had unrelated changes before the phase, do not include them in the phase commit. If changes cannot be isolated safely, stop and ask the user.

## Stop conditions

Stop immediately and report if any of these occur:

- the plan source is missing or ambiguous;
- the bootstrap or plan-synthesis workflow cannot extract required phase metadata;
- existing uncommitted changes may be overwritten or accidentally committed;
- a workflow subagent reports unclear ownership, scope expansion, or missing dependencies;
- validation fails after the repair loop;
- generated files appear outside approved output locations;
- the CLI/API/tooling contract becomes unclear;
- a phase cannot be committed without including unrelated changes;
- the plan requires a decision that has not been made.

## Adaptive execution selection

For every workflow subagent, select and state an enforceable `executionProfile`, `model`, `thinkingLevel`, and `mode` from the plan's declared command-layer mapping. Do not infer a profile from prompt text in the runtime and never emit `tools`, `requiredTools`, raw extension names, or other authority bypasses. If the plan declares catalog requirement IDs, bootstrap must prove that the installed versioned profile/catalog maps each requirement to an available tool classified for the selected mode before launching file-changing work. Unknown, unavailable, unclassified, or mode-denied requirements stop the phase; they are never silently dropped. Generated scripts select the approved profile/mode only because catalog requirements are internal host configuration, not public agent options. Use `read` for discovery/review, `verify` for deterministic checks (Bash may mutate), and `write` only for owned edits. Omit `mode` only when the plan explicitly identifies a legacy-compatibility requirement; it is not a safety boundary. Skills remain instructions and cannot widen the resolved surface.

Use six supported thinking levels only: `off`, `minimal`, `low`, `medium`, `high`, and `xhigh`. An explicit unavailable model or unsupported thinking level is a failure to report, not a reason to silently inherit, clamp, or retry at higher capability. Escalate only semantic ambiguity; do not escalate auth, network, dependency, tool-resolution, ownership, or test-infrastructure failures.

## Workflow script guidance

When creating workflow scripts for the `workflow` tool:

- The first statement must be `export const meta = { name: '...', description: '...' }`.
- Use plain deterministic JavaScript only.
- Do not use TypeScript syntax, imports, `require`, filesystem APIs, network APIs, `Date.now()`, `new Date()`, or `Math.random()`.
- Use available globals only: `agent`, `parallel`, `pipeline`, `loop`, `phase`, `log`, `artifacts`, `args`, `cwd`, `process.cwd()`, and `budget`.
- Every workflow must call `agent()` or `loop()` at least once.
- Every `agent()` call must include a unique short label.
- Use `parallel()` only with functions, not promises.
- Use schemas for manifest extraction and phase reports when practical.
- Return compact JSON-serializable reports.

## Required bootstrap / plan-synthesis workflow shape

The bootstrap workflow, or the plan-synthesis workflow in discussion-to-plan mode, should return at least:

- `ok`;
- `planPath` (existing or generated);
- `executionMode`;
- `phaseGroups`;
- `objectives`;
- `globalValidation`;
- `globalStopConditions`;
- `initialVcsState`;
- `preexistingChanges`;
- `safeToStart`;
- `firstPhase`;
- `risks`;
- `questions`;
- `generatedPlan` boolean;
- `requiresApprovalBeforeImplementation` boolean.

If `safeToStart` is false, stop and ask the user how to proceed. If `requiresApprovalBeforeImplementation` is true, stop after plan synthesis and ask before launching implementation phase workflows.

## Required final response format

When all requested phases are complete, respond with:

1. Phases completed and commit IDs/descriptions.
2. Summary of changes by phase.
3. Files changed.
4. Validation commands run and results.
5. Skipped validations and reasons.
6. Known risks, deferrals, or follow-ups.
7. Current `jj status` summary.

If stopped early, respond with:

1. Phase/objective where execution stopped.
2. Exact stop condition.
3. Validation or workflow evidence.
4. Current VCS state.
5. Recommended next action.
