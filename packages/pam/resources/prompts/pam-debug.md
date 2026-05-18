---
description: Debug a PAM run, invocation, manifest, policy, or attention item
argument-hint: "<pam-ref-or-id> [symptom]"
---

Debug this PAM object or id: `$1`

Symptom/context:
${@:2}

Workflow:
1. Normalize the target to a PAM ref when possible (`run:`, `invocation:`, `manifest:`, `task:`, `attentionItem:`).
2. Open `/pam inspect <ref>` and summarize status, severity, actions, relations, and latest timeline events.
3. Use `/pam topology <ref>`, `/pam timeline <ref>`, and `/pam lineage <ref>` when graph or provenance context is needed.
4. If policy/tooling is relevant, use `/pam explain-policy <ref>`.
5. If a manifest exists, inspect `/pam manifest <id>` and determine replay eligibility before recommending retry/replay.
6. Record durable findings with `pam_record_insight` if the user wants the lesson preserved.
