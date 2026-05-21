---
description: Design or revise a PAM typed agent with draft review and approval workflow
argument-hint: "<agent-id-or-new> <purpose>"
---

Design or revise PAM typed agent `$1`.

Purpose and requirements:
${@:2}

Workflow:
1. List and inspect existing PAM agents to avoid duplicate capabilities.
2. Define the agent contract: purpose, input schema, output schema, default policy, model/tool needs, and validation strategy.
3. If revising, use `pam_edit_agent`; if creating, use `pam_create_agent`. Keep the revision as a draft.
4. Inspect `revision:<id>` and explain risks, provenance, and rationale before approval.
5. Only approve with explicit user confirmation.
6. Create a small safe test input and run with `/pam run <agent>` or compact `pam_run` after approval. Use `pam_run_typed` only for advanced exact-control typed-path debugging.
7. Record design decisions with `feedback_record` when appropriate.
