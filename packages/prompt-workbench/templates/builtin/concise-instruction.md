---
id: concise-instruction
label: Concise instruction
description: Compress rough notes into a short direct instruction.
defaultOptions:
  outputStructure: concise-paragraph
  verbosity: concise
  assumptionsPolicy: omit
  questionsPolicy: max-3
  acceptanceCriteria: none
selectionHints:
  - short prompt
  - concise
  - direct instruction
---

# Objective

Turn the raw capture into the shortest clear instruction that preserves the user's actual intent.

# Rules

- Prefer one paragraph or a compact bullet list.
- Remove hedging and process chatter.
- Keep constraints and must-not-do items.
- Ask only essential questions.
