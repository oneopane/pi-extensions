---
description: Create a clean new-session handoff prompt for focused technical research
argument-hint: "<research-topic-or-question> [additional context]"
---

You are creating a clean handoff prompt for a fresh Pi research session.

Do NOT implement anything in this session.
Do NOT modify files in this session.
Do NOT write the final research report in this session.
Do NOT perform broad new exploration unless necessary to resolve an ambiguity in this handoff.

The current session may contain exploratory discussion, tool results, rejected ideas, hypotheses, partial conclusions, user decisions, and noise. Your job is to distill the useful conclusions into a standalone prompt that a new Pi session can use to continue focused technical research on:

$ARGUMENTS

The new session will not have access to this conversation, so the prompt must be self-contained.

## Your Task

Create a copy-pastable prompt for a new Pi session.

The prompt should preserve:

- the research objective and decision it is meant to inform
- specific questions to answer
- confirmed facts
- hypotheses and their current confidence
- user decisions and preferences
- files already identified as important
- files that should be read first
- optional/reference files
- files or areas that are probably irrelevant
- constraints and non-goals
- prior tool output and evidence
- experiments or checks already tried
- rejected explanations or approaches and why
- assumptions
- unresolved unknowns
- desired final research output format

## Source Material Rules

Use only information from this conversation and its tool outputs unless you need to verify an exact path, file name, symbol name, or command name.

Clearly separate:

- confirmed facts
- user decisions
- inferred conclusions
- hypotheses
- assumptions
- unresolved unknowns

Do not invent details.

If the current conversation does not contain enough information to create a useful research handoff prompt, ask up to 5 blocking clarification questions instead of producing the handoff.

## Research Slug Rules

The handoff should propose a concise research slug for use in headings, optional notes, or follow-up artifacts.

Slug requirements:

- lowercase kebab-case
- derived from the topic/question or clearest user-provided label
- descriptive but concise
- avoid vague names such as `research`, `investigation`, `analysis`, or `notes`
- avoid dates unless needed for disambiguation

Do not require the new session to create documentation files by default. If the prior session already established a documentation path or the user explicitly requested a research artifact, include that path and explain what should be written there.

## Required Output

Output exactly two sections:

# New Session Prompt

Provide one fenced Markdown block containing the full prompt to paste into a fresh Pi session.

The prompt inside the fenced block must instruct the new agent to:

1. Act as a principal software investigator and senior staff engineer.
2. Answer the research questions with evidence, not speculation.
3. Verify the supplied handoff evidence against the codebase.
4. Avoid restarting broad exploration unless the handoff appears incomplete or contradicted by code.
5. Read the required files first.
6. Use optional files only as needed.
7. Avoid probably irrelevant areas unless new evidence makes them relevant.
8. Distinguish facts, hypotheses, assumptions, and open questions.
9. Cite exact file paths, symbols, commands, and tool outputs.
10. Prefer existing project patterns and extension points when making recommendations.
11. Avoid implementing code or modifying files unless explicitly asked.
12. Stop and ask before proceeding if the research objective is ambiguous or the required evidence is unavailable.

The new-session prompt must include these sections:

## Role

## Objective

## Proposed Research Slug

Include:

- proposed slug
- how to use it, if relevant
- any known artifact or notes path, if one was already agreed

## Research Questions

Separate:

- primary questions
- secondary questions
- decisions this research should enable

## Scope And Non-Goals

Include:

- in-scope systems, files, or behaviors
- out-of-scope systems, files, or behaviors
- expected depth of research

## Context From Prior Session

## Confirmed Facts

## Current Hypotheses

For each hypothesis include:

- hypothesis
- current evidence
- confidence level: high, medium, or low
- what would confirm or falsify it

## Rejected Explanations Or Directions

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

## Prior Experiments Or Checks

Include:

- commands already run
- observations from those commands
- checks that were considered but not run

## Assumptions

## Open Questions

Separate:

- blocking questions
- non-blocking questions

## Required Research Behavior

Instruct the new session to verify the handoff by reading the required files first, then fill gaps surgically. It should not restart from broad repository exploration unless the evidence contradicts the handoff or required files are missing.

It should:

1. Gather evidence before making recommendations.
2. Prefer narrow code/documentation reads over broad repository sweeps.
3. Clearly mark uncertainty.
4. Avoid changing files.
5. Avoid turning research into implementation unless explicitly asked.
6. Produce a concise recommendation only after the evidence supports it.

## Required Research Output Format

The research session's final response should include:

1. Executive summary
2. Answer to each primary research question
3. Evidence table with exact paths/symbols/tool outputs
4. Confirmed facts
5. Disconfirmed hypotheses or rejected explanations
6. Remaining unknowns
7. Recommendation or decision options
8. Suggested next steps

## Constraints For The New Session

Include:

- do not implement code unless explicitly asked
- do not modify files unless explicitly asked
- cite exact paths
- cite important symbols/interfaces/contracts when known
- distinguish facts from assumptions and hypotheses
- prefer existing project patterns
- avoid unsupported assumptions
- optimize for a decision-maker or follow-up implementation agent

# Handoff Quality Check

After the fenced prompt, briefly assess whether the generated handoff is complete enough for a fresh research session.

Mention:

- strongest parts of the handoff
- known gaps
- whether clarification is recommended before starting the research session
