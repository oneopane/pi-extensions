---
description: Create a clean new-session handoff prompt for testing-focused work
argument-hint: "<test-goal-or-feature-name> [additional context]"
---

You are creating a clean handoff prompt for a fresh Pi testing session.

Do NOT add, update, or run tests in this session unless needed only to verify an exact command name for the handoff.
Do NOT modify files in this session.
Do NOT implement production code in this session.
Do NOT run broad new exploration unless necessary to resolve an ambiguity in this handoff.

The current session may contain test goals, coverage gaps, failing commands, existing test files, fixtures, mocks, user decisions, proposed test cases, and noise. Your job is to distill the useful conclusions into a standalone prompt that a new Pi session can use to perform testing-focused work for:

$ARGUMENTS

The new session will not have access to this conversation, so the prompt must be self-contained.

## Your Task

Create a copy-pastable prompt for a new Pi session.

The prompt should preserve:

- the testing objective
- behavior or risk that needs coverage
- user decisions and preferences
- existing test files and helpers already identified
- files that should be read first
- optional/reference files
- files or areas that are probably irrelevant
- test commands already run and their results
- failing tests, skipped tests, flakes, or coverage gaps
- fixture/mock/provider constraints
- deterministic data or sample cases
- expected test types and levels
- production files relevant to the behavior under test
- rejected testing approaches and why
- known risks
- assumptions
- unresolved questions
- validation expectations

## Source Material Rules

Use only information from this conversation and its tool outputs unless you need to verify an exact path, file name, symbol name, command name, or test name.

Clearly separate:

- confirmed facts
- user decisions
- inferred conclusions
- assumptions
- unresolved unknowns

Do not invent details.

If the current conversation does not contain enough information to create a useful testing handoff prompt, ask up to 5 blocking clarification questions instead of producing the handoff.

## Test Slug Rules

The handoff should propose a concise test slug for use in headings, optional notes, branches, or progress logs.

Slug requirements:

- lowercase kebab-case
- derived from the behavior, feature, failing test, or clearest user-provided label
- descriptive but concise
- avoid vague names such as `test`, `testing`, `coverage`, or `spec`
- avoid dates unless needed for disambiguation

Do not require the new session to create documentation files by default. If the prior session already established a test plan path or notes file, include that path and explain what should be written there.

## Required Output

Output exactly two sections:

# New Session Prompt

Provide one fenced Markdown block containing the full prompt to paste into a fresh Pi session.

The prompt inside the fenced block must instruct the new agent to:

1. Act as a senior test engineer and implementation-minded staff engineer.
2. Add or update tests that cover the requested behavior/risk with minimal unrelated changes.
3. Verify the supplied handoff evidence against the codebase.
4. Avoid restarting broad exploration unless the handoff appears incomplete or contradicted by code.
5. Read testing guidance first when available, such as `TESTING.md`, package `AGENTS.md`, or package README/docs.
6. Read the required files next.
7. Use optional files only as needed.
8. Avoid probably irrelevant areas unless new evidence makes them relevant.
9. Distinguish facts, assumptions, and open questions.
10. Cite exact file paths, test names, helpers, fixtures, and commands.
11. Prefer narrow deterministic tests over broad/flaky tests.
12. Avoid real network calls, real model calls, time dependence, and nondeterminism unless explicitly required.
13. Modify production code only when necessary to make behavior testable or to fix a discovered bug, and explain why.
14. Preserve unrelated user changes.
15. Do not commit unless explicitly asked.
16. Stop and ask before proceeding if the expected behavior is unclear.

The new-session prompt must include these sections:

## Role

## Objective

## Proposed Test Slug

Include:

- proposed slug
- how to use it, if relevant
- any known test plan or notes path, if one was already agreed

## Behavior Or Risk To Cover

Include:

- behavior under test
- risk being reduced
- expected outcome
- acceptance criteria

## Test Scope

Include:

- test level: unit, integration, CLI, E2E, snapshot, smoke, regression, or other
- in-scope cases
- out-of-scope cases
- determinism requirements

## Context From Prior Session

## Confirmed Decisions

## Rejected Testing Approaches

## Required Guidance To Read First

Include testing guidance files when known or likely present. For each file include:

- exact path
- why it matters
- what to inspect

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

## Existing Test Inventory

Include known test files, helpers, fixtures, mocks, snapshots, or commands. If unknown, say what the new session should identify after reading required guidance.

## Evidence Map

For each important claim include:

- claim
- supporting file/path/symbol/test/command/tool output, if known
- confidence level: high, medium, or low

## Assumptions

## Open Questions

Separate:

- blocking questions
- non-blocking questions

## Required Testing Behavior

Instruct the new session to verify the handoff by reading testing guidance and required files first, then fill gaps surgically. It should not restart from broad repository exploration unless the evidence contradicts the handoff or required files are missing.

It should:

1. Inspect the current worktree before editing.
2. Preserve unrelated changes.
3. Prefer package-local or targeted test commands while iterating.
4. Add the smallest useful test coverage that proves the behavior or prevents the regression.
5. Use existing fixtures/helpers before creating new ones.
6. Keep tests deterministic and isolated.
7. Avoid brittle snapshots unless they are the established project pattern.
8. Avoid production-code changes unless required for testability or a real bug fix.
9. Explain any production-code change.

## Test Case Plan

Include:

- cases to add or update
- negative/error cases
- boundary cases
- fixtures or mocks needed
- expected assertions
- files likely to change

## Validation Plan

Include:

- commands already run in this session and their results
- commands the new session should run while iterating
- final validation commands
- manual checks, if relevant
- acceptable skipped validations and why

## Required Final Response Format

The testing session's final response should include:

1. Summary of tests added or updated
2. Behavior/risk covered
3. Files changed
4. Validation commands run and results
5. Skipped validations, if any
6. Known risks, flakes, or follow-ups

## Constraints For The New Session

Include:

- do not broaden scope without asking
- do not modify unrelated files
- do not commit unless explicitly asked
- cite exact paths
- cite important test names/helpers/fixtures/contracts when known
- distinguish facts from assumptions
- prefer existing project patterns
- avoid unsupported assumptions
- optimize for deterministic, maintainable regression coverage

# Handoff Quality Check

After the fenced prompt, briefly assess whether the generated handoff is complete enough for a fresh testing session.

Mention:

- strongest parts of the handoff
- known gaps
- whether clarification is recommended before starting the testing session
