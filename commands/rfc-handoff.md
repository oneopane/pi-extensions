---
description: Create a clean new-session handoff prompt for producing an implementation-ready RFC
argument-hint: "<feature-or-project-name> [additional context]"
---

You are creating a clean handoff prompt for a fresh Pi session.

Do NOT create the RFC now.
Do NOT implement anything.
Do NOT modify files.
Do NOT write the final RFC/design documents.
Do NOT perform broad new exploration unless necessary to resolve an ambiguity in this handoff.

The current session may contain exploratory discussion, tool results, rejected ideas, partial conclusions, user decisions, and noise. Your job is to distill the useful conclusions into a standalone prompt that a new Pi session can use to produce an implementation-ready technical design/RFC for:

$ARGUMENTS

The new session will not have access to this conversation, so the prompt must be self-contained.

## Your Task

Create a copy-pastable prompt for a new Pi session.

The prompt should preserve:

- the feature/project/design objective
- conclusions reached in this conversation
- user decisions and preferences
- files already identified as important
- files that should be read first
- optional/reference files
- files or areas that are probably irrelevant
- architectural constraints
- agreed implementation direction
- rejected alternatives and why
- known risks
- assumptions
- unresolved questions
- evidence from code/docs/tool output when available
- the documentation artifact plan for the RFC/design package

## Source Material Rules

Use only information from this conversation and its tool outputs unless you need to verify an exact path, file name, symbol name, or command name.

Clearly separate:

- confirmed facts
- user decisions
- inferred conclusions
- assumptions
- unresolved unknowns

Do not invent details.

If the current conversation does not contain enough information to create a useful handoff prompt, ask up to 5 blocking clarification questions instead of producing the handoff.

## Slug And Artifact Planning Rules

The handoff must propose a documentation slug and include instructions for the new session to write the final RFC/design package into:

```text
docs/plans/<proposed-slug>/
```

Slug requirements:

- lowercase kebab-case
- derived from the feature/project name or the clearest user-provided project label
- descriptive but concise
- avoid vague names such as `rfc`, `plan`, `design`, `architecture`, or `implementation`
- avoid dates unless needed for disambiguation
- if an existing related docs/plans directory was discussed, prefer reusing it
- if a collision with an existing directory is possible, instruct the new session to inspect before writing and choose a collision-safe suffix if needed

Default document layout for the generated new-session prompt:

```text
docs/plans/<proposed-slug>/
  README.md
  01-context-and-existing-system.md
  02-proposed-architecture.md
  03-file-level-change-plan.md
  04-implementation-plan.md
  05-testing-rollout-and-risks.md
```

For large or high-risk designs, the generated prompt may also instruct the new session to create:

```text
  evidence.md
  open-questions.md
  decision-log.md
```

The generated prompt should explain the purpose of each file and whether the new session should create new files, update existing files, or inspect before deciding.

## Required Output

Output exactly two sections:

# New Session Prompt

Provide one fenced Markdown block containing the full prompt to paste into a fresh Pi session.

The prompt inside the fenced block must instruct the new agent to:

1. Act as a principal software architect and senior staff engineer.
2. Produce an implementation-ready technical design/RFC.
3. Verify the supplied handoff evidence against the codebase.
4. Avoid restarting broad exploration unless the handoff appears incomplete or contradicted by code.
5. Read the required files first.
6. Use optional files only as needed.
7. Avoid probably irrelevant areas unless new evidence makes them relevant.
8. Distinguish facts, assumptions, and open questions.
9. Cite exact file paths and symbols.
10. Prefer existing project patterns and extension points.
11. Write the final RFC/design package to the proposed docs/plans directory.
12. Do not implement code or modify non-documentation files unless explicitly asked.

The new-session prompt must include these sections:

## Role

## Objective

## Proposed Documentation Slug And Output Directory

Include:

- proposed slug
- target directory: `docs/plans/<proposed-slug>/`
- collision-handling instructions
- whether the new session should create or update files

## Documentation Output Instructions

Include the expected file layout and purpose of each document. Default to:

- `README.md` — overview, navigation, status, and high-level recommendation
- `01-context-and-existing-system.md` — current architecture, relevant flows, constraints, and evidence
- `02-proposed-architecture.md` — proposed design, diagrams, alternatives, and tradeoffs
- `03-file-level-change-plan.md` — relevant file inventory and expected changes
- `04-implementation-plan.md` — atomic implementation steps suitable for coding agents
- `05-testing-rollout-and-risks.md` — testing, rollout, migration, observability, rollback, and risks

Also instruct the new session to:

1. Determine the repository root from the current working directory.
2. Check whether `docs/plans/` exists.
3. Check whether the proposed slug directory already exists.
4. If it exists, inspect it and decide whether to update it or propose a collision-safe suffix.
5. Keep all RFC/design package content inside that directory unless the user overrides the location.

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

## Assumptions

## Open Questions

Separate:

- blocking questions
- non-blocking questions

## Required Research Behavior

Instruct the new session to verify the handoff by reading the required files first, then fill gaps surgically. It should not restart from broad repository exploration unless the evidence contradicts the handoff or required files are missing.

## Required RFC Output Format

The RFC/design package produced by the new session should cover:

1. Executive Summary
2. Existing System Analysis
3. Relevant File Inventory
4. External Dependencies and Documentation
5. Proposed Architecture
6. File-Level Change Plan
7. Atomic Implementation Plan
8. Testing Strategy
9. Migration and Rollout Plan
10. Risks, Unknowns, and Open Questions
11. Acceptance Criteria
12. Implementation Agent Checklist

## Constraints For The New Session

Include:

- do not implement code unless explicitly asked
- do not modify non-documentation files unless explicitly asked
- cite exact paths
- cite important symbols/interfaces/contracts when known
- distinguish facts from assumptions
- prefer existing project patterns
- avoid unsupported assumptions
- optimize for autonomous or semi-autonomous implementation agents
- make implementation tasks atomic, dependency-aware, independently reviewable, and independently testable

# Handoff Quality Check

After the fenced prompt, briefly assess whether the generated handoff is complete enough for a fresh session.

Mention:

- strongest parts of the handoff
- known gaps
- whether clarification is recommended before starting the new RFC session
