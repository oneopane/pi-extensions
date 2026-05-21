# PAM Durable Flow Test Quarantine Log

This log tracks tests that are temporarily quarantined, rewritten, or deleted during the PAM durable-flow/Ralph/RLM refactor.

Use this only for tests that encode obsolete private implementation details or transitional assumptions. Do not use it to hide public contract regressions or real implementation bugs.

## Policy

Tests are classified as:

```text
contract
  public SDK/tool/userspace behavior that should remain stable

architecture
  tests for new durable events, projectors, Flow IR, and runtime semantics

migration
  old behavior that should remain during transition but may need new internals

legacy
  tests that assert obsolete private implementation details
```

Legacy tests may be quarantined or deleted if they assert obsolete architecture. Quarantine requires:

```text
test path/name
classification
reason obsolete or temporarily failing
replacement test added or planned
phase expected to restore coverage
current status
```

Full test suite must be green by final hardening before implementation is considered complete.

## Quarantined / rewritten tests

| Date | Test path/name | Classification | Reason | Replacement coverage | Restore phase | Status |
|---|---|---|---|---|---|---|
| _none yet_ | | | | | | |

## Deleted tests

| Date | Test path/name | Classification | Reason for deletion | Replacement coverage | Commit/change |
|---|---|---|---|---|---|
| _none yet_ | | | | | |

## Stabilization note — 2026-05-20

The repository-wide testing improvements review identified stale PAM test failures in these clusters: `test/store.test.ts` type drift/private backend access, invocation manifest fixtures missing typed agent definitions, durable `ProgramRun`/`NodeRun` projection fixtures, attention derivation expectations, and projection/search/completion fixture drift.

Current status: these clusters have been rewritten/fixed rather than quarantined or deleted. `bun run typecheck:test:pam` and `bun run test:pam` are expected to pass. No known PAM tests are quarantined under this policy.

## Notes

- Prefer rewriting tests around the new event-sourced architecture over patching obsolete assertions.
- Public contract tests should be preserved unless an intentional contract change is documented in `docs/pam_rlm_ralph_plan.md` or the phase notes.
- If more than five tests fail after a planned cutover, stop fixing failures one by one and classify failures before continuing.
