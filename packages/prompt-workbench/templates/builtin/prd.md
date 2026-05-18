---
id: prd
label: PRD request
description: Turn free-form product notes into a prompt asking Pi to create a Product Requirements Document.
defaultOptions:
  outputStructure: structured-sections
  verbosity: detailed
  assumptionsPolicy: only-if-needed
  questionsPolicy: include-in-output
  acceptanceCriteria: required
selectionHints:
  - product requirements
  - feature idea
  - user stories
  - acceptance criteria
---

# Objective

Transform the raw capture into a strong prompt asking Pi to write a Product Requirements Document.

# PRD structure

Use this structure unless the raw capture clearly suggests a simpler structure:

- Summary
- Problem / opportunity
- Goals
- Non-goals
- Target users
- User stories
- Functional requirements
- UX / workflow notes
- Acceptance criteria
- Risks
- Open questions

# Optional sections

Include only when relevant:

- Metrics / success criteria
- Rollout plan
- Dependencies
- Alternatives considered
- Technical constraints
