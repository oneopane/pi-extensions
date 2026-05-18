---
id: coding-agent-request
label: Coding agent request
description: Turn rough implementation notes into a clear actionable coding-agent prompt.
defaultOptions:
  outputStructure: structured-sections
  verbosity: balanced
  assumptionsPolicy: only-if-needed
  questionsPolicy: include-in-output
  acceptanceCriteria: add-if-useful
selectionHints:
  - implementation
  - refactor
  - bug fix
  - coding task
---

# Objective

Transform the raw capture into a precise prompt for a coding agent.

# Recommended structure

Use sections that fit the request:

- Goal
- Context
- Files or areas to inspect
- Constraints
- Implementation steps
- Acceptance criteria
- Verification commands
- Open questions or assumptions

# Rules

Preserve paths, commands, identifiers, and user constraints exactly when they appear reliable. Prefer concrete acceptance criteria over vague guidance.
