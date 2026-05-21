---
description: Create a clean new-session handoff prompt for code or diff review
argument-hint: "<change-or-review-name> [additional context]"
---

You are creating a clean handoff prompt for a fresh Pi review session.

Do NOT perform the review in this session.
Do NOT modify files in this session.
Do NOT add inline review comments in this session.
Do NOT run broad new exploration unless necessary to resolve an ambiguity in this handoff.

The current session may contain intended behavior, changed files, diff summaries, test output, review concerns, accepted tradeoffs, user decisions, and noise. Your job is to distill the useful conclusions into a standalone prompt that a new Pi session can use to review:

$ARGUMENTS

The new session will not have access to this conversation, so the prompt must be self-contained.

## Your Task

Create a copy-pastable prompt for a new Pi session.

The prompt should preserve:

- the review objective and scope
- intended behavior of the change
- changed files, hunks, commits, branches, or review session details already identified
- user decisions and known acceptable tradeoffs
- files that should be read first
- optional/reference files
- files or areas that are probably irrelevant
- architectural constraints and invariants
- tests already run and their results
- known risks and reviewer concerns
- rejected alternatives and why
- assumptions
- unresolved questions
- expected review output format

## Source Material Rules

Use only information from this conversation and its tool outputs unless you need to verify an exact path, file name, symbol name, command name, commit id, branch name, or Hunk session detail.

Clearly separate:

- confirmed facts
- user decisions
- intended behavior
- inferred concerns
- assumptions
- unresolved unknowns

Do not invent details.

If the current conversation does not contain enough information to create a useful review handoff prompt, ask up to 5 blocking clarification questions instead of producing the handoff.

## Review Slug Rules

The handoff should propose a concise review slug for use in headings, optional notes, or progress logs.

Slug requirements:

- lowercase kebab-case
- derived from the change/review name or clearest user-provided label
- descriptive but concise
- avoid vague names such as `review`, `diff`, `change`, or `pr`
- avoid dates unless needed for disambiguation

Do not require the new session to create documentation files by default. If the prior session already established a review notes path or Hunk session, include that detail and explain how it should be used.

## Required Output

Output exactly two sections:

# New Session Prompt

Provide one fenced Markdown block containing the full prompt to paste into a fresh Pi session.

The prompt inside the fenced block must instruct the new agent to:

1. Act as a senior staff code reviewer.
2. Review the change for correctness, maintainability, safety, tests, and integration risks.
3. Verify the supplied handoff evidence against the codebase and current diff.
4. Avoid restarting broad exploration unless the handoff appears incomplete or contradicted by code.
5. Inspect the diff or specified review target first.
6. Read the required files next.
7. Use optional files only as needed.
8. Avoid probably irrelevant areas unless new evidence makes them relevant.
9. Distinguish facts, assumptions, questions, and opinions.
10. Cite exact file paths, symbols, and lines/hunks when possible.
11. Prioritize substantive issues over style nits.
12. Avoid implementing fixes unless explicitly asked.
13. Add Hunk inline comments only if explicitly asked and a live Hunk session is available.
14. Do not commit unless explicitly asked.
15. Stop and ask before proceeding if the review target is ambiguous or unavailable.

The new-session prompt must include these sections:

## Role

## Objective

## Proposed Review Slug

Include:

- proposed slug
- how to use it, if relevant
- known review target: diff range, commit id, branch, PR, Hunk session, or files

## Review Scope

Include:

- in-scope files, behaviors, or risks
- out-of-scope files, behaviors, or risks
- review depth requested

## Intended Behavior

Summarize what the change is supposed to do and any acceptance criteria already known.

## Context From Prior Session

## Confirmed Decisions And Accepted Tradeoffs

## Known Review Concerns

## Required Review Target

Include known diff commands, commit ranges, Hunk session details, or changed files. If unknown, instruct the new session to determine the current VCS/review target before reviewing.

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
- supporting file/path/symbol/diff hunk/tool output, if known
- confidence level: high, medium, or low

## Tests And Validation Already Known

Include:

- commands already run and results
- tests added or changed, if known
- coverage gaps, if known

## Assumptions

## Open Questions

Separate:

- blocking questions
- non-blocking questions

## Required Review Behavior

Instruct the new session to verify the handoff by inspecting the review target and reading the required files first, then fill gaps surgically. It should not restart from broad repository exploration unless the evidence contradicts the handoff or required files are missing.

It should:

1. Inspect the current worktree/review target before forming conclusions.
2. Preserve unrelated changes.
3. Focus on bugs, broken contracts, missing tests, data loss, security/privacy issues, migration risks, API compatibility, and maintainability hazards.
4. Avoid style-only comments unless they hide a real problem or violate an explicit project norm.
5. Separate blocking findings from non-blocking suggestions.
6. Provide precise evidence for every finding.
7. Avoid fixing code unless explicitly asked.

## Required Review Output Format

The review session's final response should include:

1. Overall recommendation: approve, approve with comments, request changes, or blocked/needs info
2. Blocking findings, ordered by severity
3. Non-blocking findings or suggestions
4. Test coverage assessment
5. Questions for the author
6. Positive notes, if useful
7. Files/hunks reviewed and any areas not reviewed

Each finding should include:

- severity
- exact path and line/hunk when possible
- issue
- why it matters
- suggested fix or mitigation

## Constraints For The New Session

Include:

- do not implement code unless explicitly asked
- do not modify files unless explicitly asked
- do not add Hunk comments unless explicitly asked
- cite exact paths and hunks/lines when possible
- cite important symbols/interfaces/contracts when known
- distinguish facts from assumptions and opinions
- prefer existing project patterns
- avoid unsupported assumptions
- optimize for high-signal review feedback

# Handoff Quality Check

After the fenced prompt, briefly assess whether the generated handoff is complete enough for a fresh review session.

Mention:

- strongest parts of the handoff
- known gaps
- whether clarification is recommended before starting the review session
