# Open questions

## Blocking for implementation start

### Q1 — Should capability profile metadata stay in session-index labels for v1?

Recommendation: yes.

Rationale:

- `PiSessionIndexRecord` already supports `purpose`, `labels`, and `links`.
- Labels avoid schema churn while the profile catalog stabilizes.
- PAM can still persist authoritative profile snapshots in manifests.

Resolution path:

- Use label convention in first implementation.
- Promote to a formal shared annotation type only after two or more packages need typed access.

### Q2 — How should PAM restrict extension side effects in child sessions?

Recommendation: use a restricted/custom Pi `ResourceLoader` in addition to `tools` filtering.

Rationale:

- Pi SDK `tools` controls active tool names.
- Extension event hooks can still run if the extension is loaded.
- PAM `ExecutionPolicy` already models `extensions` and `extensionAllowlist`, but current SDK dispatch needs concrete resource-loader enforcement.

Resolution path:

- Prototype `extensions: none` and `extensions: allowlist` in `packages/pam/src/sdkDispatch.ts` or a new session-profile SDK adapter.
- Add doctor checks and negative tests.

### Q3 — What is the exact initial PAM profile catalog?

Recommendation: start with small built-ins:

- `pam-coordinator.v1`
- `pam-worker-readonly.v1`
- `pam-worker-edit.v1`
- `pam-worker-shell.v1`
- `pam-reviewer.v1`
- `e2e-dummy-model.v1`

Resolution path:

- Implement these as code constants.
- Add tests before exposing profile overrides in user-facing schemas.

## Non-blocking / design refinement

### Q4 — Should Prompt Workbench export by calling PAM tools or by writing a portable artifact?

Recommendation: support portable artifact first; optionally add a command that guides/calls PAM later.

Rationale:

- Portable artifact keeps package boundary clean.
- Direct PAM import can be added once draft lifecycle is stable.

### Q5 — Should Hunkdiff write session-index annotations on every tool call?

Recommendation: no; annotate when a Hunk session is selected/inspected or when a PAM reviewer profile invokes Hunk tools.

Rationale:

- Avoid noisy writes.
- Preserve Hunkdiff as thin live-review tooling.

### Q6 — Should Improvement Kit know about capability profiles?

Recommendation: not as runtime semantics.

Rationale:

- Improvement Kit can record feedback/evidence about profile behavior.
- PAM owns enforcement and manifests.

### Q7 — Which providers should be next after Codex?

Recommendation: do not name a committed provider in v1 beyond Codex.

Resolution path:

- Add adapters only when a consumer has an observed provider behavior and tests.
- Keep Prompt Workbench allowlist explicit.

### Q8 — Should old granular PAM tools be hidden or just de-emphasized?

Recommendation: keep `both` default during rollout, de-emphasize granular tools in guidance, and reserve hiding for a later compatibility decision.

### Q9 — How much generated e2e evidence should be preserved?

Recommendation: ignore generated e2e logs in this RFC unless a specific test failure requires evidence.

Rationale:

- Current working copy has many `.pi/pi-extensions-e2e-logs/**` additions.
- They are not needed for this architecture design.
