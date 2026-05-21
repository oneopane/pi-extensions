---
description: Run a PAM typed agent safely with schema-aware inputs and inspection follow-up
argument-hint: "<agent-id> [goal/input]"
---

Use PAM to run the typed agent `$1` for this request:

$@

Steps:
1. Reload or inspect the PAM registry if the agent definition may be stale.
2. Inspect the agent input/output schema and defaults.
3. Prepare structured input from the request; ask if required fields are missing.
4. Use `/pam run $1` for guided UI input or `pam_run` for direct compact structured execution. Use `pam_run_typed` only when advanced exact-control typed-path behavior is explicitly needed.
5. After execution, report runId/invocationId/taskId and inspect the resulting run/manifest if status is not succeeded.
