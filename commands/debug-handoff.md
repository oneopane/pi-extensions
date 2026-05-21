---
description: Create a clean new-session handoff prompt for debugging or root-cause analysis
argument-hint: "<bug-or-failure-name> [additional context]"
---

You are creating a clean handoff prompt for a fresh Pi debugging session.

Do NOT debug or fix the issue in this session.
Do NOT modify files in this session.
Do NOT run broad new exploration unless necessary to resolve an ambiguity in this handoff.
Do NOT discard failed hypotheses; they are useful if clearly labeled.

The current session may contain symptoms, logs, stack traces, failed commands, partial diagnoses, hypotheses, attempted fixes, user decisions, and noise. Your job is to distill the useful conclusions into a standalone prompt that a new Pi session can use to diagnose and, if appropriate, fix:

$ARGUMENTS

The new session will not have access to this conversation, so the prompt must be self-contained.

## Your Task

Create a copy-pastable prompt for a new Pi session.

The prompt should preserve:

- the bug or failure being investigated
- observed symptoms
- expected vs actual behavior
- reproduction steps
- environment details
- exact commands already run and their results
- logs, errors, stack traces, and important output snippets
- user decisions and constraints
- suspected files, symbols, or subsystems
- files that should be read first
- optional/reference files
- files or areas that are probably irrelevant
- hypotheses and confidence levels
- attempted fixes or diagnostics and their outcomes
- rejected explanations and why
- known risks
- assumptions
- unresolved questions
- validation and regression-test expectations

## Source Material Rules

Use only information from this conversation and its tool outputs unless you need to verify an exact path, file name, symbol name, command name, or error text.

Clearly separate:

- confirmed facts
- user decisions
- observed symptoms
- hypotheses
- assumptions
- unresolved unknowns

Do not invent details.

If the current conversation does not contain enough information to create a useful debug handoff prompt, ask up to 5 blocking clarification questions instead of producing the handoff.

## Bug Slug Rules

The handoff should propose a concise bug slug for use in headings, optional notes, branches, or progress logs.

Slug requirements:

- lowercase kebab-case
- derived from the symptom, failing command, or clearest user-provided label
- descriptive but concise
- avoid vague names such as `bug`, `debug`, `failure`, or `issue`
- avoid dates unless needed for disambiguation

Do not require the new session to create documentation files by default. If the prior session already established a documentation path, issue tracker path, or debug notes file, include that path and explain what should be written there.

## Required Output

Output exactly two sections:

# New Session Prompt

Provide one fenced Markdown block containing the full prompt to paste into a fresh Pi session.

The prompt inside the fenced block must instruct the new agent to:

1. Act as a senior debugging engineer and root-cause investigator.
2. Reproduce or verify the failure before changing code when feasible.
3. Verify the supplied handoff evidence against the codebase.
4. Avoid restarting broad exploration unless the handoff appears incomplete or contradicted by code.
5. Read the required files first.
6. Use optional files only as needed.
7. Avoid probably irrelevant areas unless new evidence makes them relevant.
8. Distinguish facts, symptoms, hypotheses, assumptions, and open questions.
9. Cite exact file paths, symbols, commands, errors, and tool outputs.
10. Prefer minimal fixes that address root cause.
11. Add or update regression tests when appropriate.
12. Preserve unrelated user changes.
13. Avoid broad refactors or symptom-masking workarounds.
14. Do not commit unless explicitly asked.
15. Stop and ask before proceeding if the issue cannot be reproduced and the next step is risky.

The new-session prompt must include these sections:

## Role

## Objective

## Proposed Bug Slug

Include:

- proposed slug
- how to use it, if relevant
- any known issue/debug artifact path, if one was already agreed

## Symptoms

Include:

- observed behavior
- expected behavior
- affected command, UI path, API, feature, or workflow
- frequency and scope, if known

## Reproduction Steps

Include exact steps and commands when known. If unknown, say what the new session must determine first.

## Environment

Include versions, OS, repo state, branch/change id, configuration, fixtures, or services when known.

## Context From Prior Session

## Confirmed Facts

## Current Hypotheses

For each hypothesis include:

- hypothesis
- supporting evidence
- confidence level: high, medium, or low
- next check to confirm or falsify it

## Attempted Diagnostics Or Fixes

Include:

- command/action
- result
- conclusion

## Rejected Explanations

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
- supporting file/path/symbol/command/log/tool output, if known
- confidence level: high, medium, or low

## Assumptions

## Open Questions

Separate:

- blocking questions
- non-blocking questions

## Required Debugging Behavior

Instruct the new session to verify the handoff by reading the required files first, then reproduce or validate the issue. It should not restart from broad repository exploration unless the evidence contradicts the handoff or required files are missing.

It should:

1. Inspect the current worktree before editing.
2. Preserve unrelated changes.
3. Reproduce the failure when feasible.
4. Identify root cause before changing code.
5. Make the smallest coherent fix that addresses root cause.
6. Add or update regression tests where practical.
7. Avoid broad refactors and speculative cleanup.
8. Report if the observed failure differs from the handoff.

## Validation And Regression Plan

Include:

- commands already run in this session and their results
- commands the new session should run before changes
- commands the new session should run after changes
- regression tests to add or update
- manual checks, if relevant
- acceptable skipped validations and why

## Required Final Response Format

The debugging session's final response should include:

1. Root cause summary
2. Summary of fix, if one was made
3. Files changed, if any
4. Validation commands run and results
5. Regression coverage added or updated
6. Skipped validations, if any
7. Known risks or follow-ups

## Constraints For The New Session

Include:

- do not broaden scope without asking
- do not modify unrelated files
- do not commit unless explicitly asked
- cite exact paths
- cite important symbols/interfaces/contracts when known
- cite exact command output or error text when relevant
- distinguish facts from hypotheses and assumptions
- prefer existing project patterns
- avoid unsupported assumptions
- optimize for root-cause clarity and regression prevention

# Handoff Quality Check

After the fenced prompt, briefly assess whether the generated handoff is complete enough for a fresh debugging session.

Mention:

- strongest parts of the handoff
- known gaps
- whether clarification is recommended before starting the debugging session
