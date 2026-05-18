---
id: questions-assumptions
label: Questions and assumptions
description: Extract unresolved questions, assumptions, and decisions from rough notes.
defaultOptions:
  outputStructure: questions-only
  verbosity: balanced
  assumptionsPolicy: include
  questionsPolicy: include-in-output
  acceptanceCriteria: none
selectionHints:
  - questions
  - assumptions
  - clarify
---

# Objective

Create a prompt that asks Pi to identify and organize unresolved questions and assumptions.

# Expected content

- Known facts
- Assumptions to verify
- Prioritized questions
- Suggested default decisions when the answer is obvious or low-risk
