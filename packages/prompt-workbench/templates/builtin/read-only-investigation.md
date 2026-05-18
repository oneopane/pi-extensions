---
id: read-only-investigation
label: Read-only investigation
description: Turn rough notes into a prompt for investigation without implementation.
defaultOptions:
  outputStructure: structured-sections
  verbosity: balanced
  tone: strict
  assumptionsPolicy: only-if-needed
  questionsPolicy: max-5
  acceptanceCriteria: add-if-useful
selectionHints:
  - investigate
  - read only
  - no changes
  - research
---

# Objective

Transform the raw capture into a prompt for read-only investigation.

# Required constraints

- Explicitly say not to modify files.
- Ask Pi to inspect relevant files, commands, logs, or docs only as needed.
- Ask for findings, evidence, risks, and recommended next steps.
- Keep implementation suggestions separate from confirmed findings.
