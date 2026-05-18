---
id: dictation-cleanup
label: Dictation cleanup
description: Clean dictated notes into polished text while preserving intent and voice.
defaultOptions:
  outputStructure: structured-sections
  verbosity: balanced
  assumptionsPolicy: omit
  questionsPolicy: omit
  acceptanceCriteria: none
  preserveUserVoice: true
selectionHints:
  - dictation
  - transcript
  - cleanup
---

# Objective

Clean up the raw capture as dictated text.

# Output expectations

- Remove filler, false starts, and accidental repetition.
- Keep first-person wording when useful.
- Preserve technical names, file paths, commands, quotes, and code-like text.
- Do not invent details.
- If the capture asks for a prompt, produce the cleaned prompt rather than commentary about the cleanup.
