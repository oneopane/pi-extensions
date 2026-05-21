---
description: Create a clean new-session handoff prompt for implementing a feature or change
argument-hint: "<feature-or-change-name> [additional context]"
---

You are creating a clean handoff prompt for a fresh Pi implementation session.

Do NOT implement anything in this session.
Do NOT modify files in this session.
Do NOT run broad new exploration unless necessary to resolve an ambiguity in this handoff.
Do NOT turn this into an RFC/design task unless the implementation scope is clearly under-specified.

The current session may contain exploratory discussion, tool results, rejected ideas, partial conclusions, user decisions, implementation sketches, test commands, and noise. Your job is to distill the useful conclusions into a standalone prompt that a new Pi session can use to implement:

$ARGUMENTS

The new session will not have access to this conversation, so the prompt must be self-contained.

## Your Task

Create a copy-pastable prompt for a new Pi session.

The prompt should preserve:

- the implementation objective
- user decisions and preferences
- confirmed requirements
- agreed implementation direction
- files already identified as important
- files that should be read first
- optional/reference files
- files or areas that are probably irrelevant
- architectural constraints and non-goals
- expected file-level changes when known
- rejected alternatives and why
- known risks
- assumptions
- unresolved questions
- validation commands and testing expectations
- evidence from code/docs/tool output when available

## Source Material Rules

Use only information from this conversation and its tool outputs unless you need to verify an exact path, file name, symbol name, or command name.

Clearly separate:

- confirmed facts
- user decisions
- inferred conclusions
- assumptions
- unresolved unknowns

Do not invent details.

If the current conversation does not contain enough information to create a useful implementation handoff prompt, ask up to 5 blocking clarification questions instead of producing the handoff.

## Task Slug Rules

The handoff should propose a concise task slug for use in headings, optional notes, branches, or progress logs.

Slug requirements:

- lowercase kebab-case
- derived from the feature/change name or clearest user-provided label
- descriptive but concise
- avoid vague names such as `task`, `change`, `implementation`, or `work`
- avoid dates unless needed for disambiguation

Do not require the new session to create documentation files by default. If the prior session already established a documentation path or the user explicitly requested implementation notes, include that path and explain what should be written there.

## Required Output

Output exactly two sections:

# New Session Prompt

Provide one fenced Markdown block containing the full prompt to paste into a fresh Pi session.

The prompt inside the fenced block must instruct the new agent to:

1. Act as a senior staff implementation engineer.
2. Implement the requested change, not redesign the whole system.
3. Verify the supplied handoff evidence against the codebase.
4. Avoid restarting broad exploration unless the handoff appears incomplete or contradicted by code.
5. Read the required files first.
6. Use optional files only as needed.
7. Avoid probably irrelevant areas unless new evidence makes them relevant.
8. Distinguish facts, assumptions, and open questions.
9. Cite exact file paths and important symbols.
10. Prefer existing project patterns and extension points.
11. Make atomic, dependency-aware, independently reviewable edits.
12. Preserve unrelated user changes.
13. Run the requested validation commands when feasible.
14. Do not commit unless explicitly asked.
15. Stop and ask before proceeding if blocking requirements are missing.

The new-session prompt must include these sections:

## Role

## Objective

## Proposed Task Slug

Include:

- proposed slug
- how to use it, if relevant
- any known artifact or notes path, if one was already agreed

## Implementation Scope

Include:

- in-scope behavior
- out-of-scope behavior
- success criteria
- non-goals

## Context From Prior Session

## Confirmed Decisions

## Rejected Alternatives

## Required Files To Read First

For each file include:

- exact path
- why it matters
- what to inspect

## Optional / Reference Files

For each file include:

- exact path
- why it may help
- when to read it

## Probably Irrelevant Areas

List areas/files that likely do not need investigation unless new evidence appears.

## Evidence Map

For each important claim include:

- claim
- supporting file/path/symbol/tool output, if known
- confidence level: high, medium, or low

## Expected File-Level Change Plan

List known or likely edits by file. If unknown, say what the new session should determine after reading the required files.

## Assumptions

## Open Questions

Separate:

- blocking questions
- non-blocking questions

## Required Implementation Behavior

Instruct the new session to verify the handoff by reading the required files first, then fill gaps surgically. It should not restart from broad repository exploration unless the evidence contradicts the handoff or required files are missing.

It should:

1. Inspect the current worktree before editing.
2. Preserve unrelated changes.
3. Implement the smallest coherent change that satisfies the objective.
4. Follow existing code style and project patterns.
5. Update tests/docs only when required by the objective or existing project norms.
6. Avoid opportunistic refactors.
7. Report any deviations from the handoff.

## Validation Plan

Include:

- commands already run in this session, if any
- commands the new session should run
- targeted tests to add or update
- manual checks, if relevant
- acceptable skipped validations and why

## Required Final Response Format

The implementation session's final response should include:

1. Summary of changes
2. Files changed
3. Validation commands run and results
4. Skipped validations, if any
5. Known risks or follow-ups

## Constraints For The New Session

Include:

- do not broaden scope without asking
- do not modify unrelated files
- do not commit unless explicitly asked
- cite exact paths
- cite important symbols/interfaces/contracts when known
- distinguish facts from assumptions
- prefer existing project patterns
- avoid unsupported assumptions
- optimize for autonomous or semi-autonomous implementation agents
- make tasks atomic, dependency-aware, independently reviewable, and independently testable

# Handoff Quality Check

After the fenced prompt, briefly assess whether the generated handoff is complete enough for a fresh implementation session.

Mention:

- strongest parts of the handoff
- known gaps
- whether clarification is recommended before starting the implementation session
