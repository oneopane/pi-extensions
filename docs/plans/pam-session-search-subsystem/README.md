# PAM Session Search Subsystem Plan

Canonical artifact: [`plan.json`](./plan.json)

## Objective

Replace unsafe/direct reliance on `pam_find_sessions` with a schema-aware `session-librarian` workflow backed by bounded JSONL search and excerpt tools.

## Recommended next subset

Implement Phase 1 only first: `P1`-`P7`.

1. Extract session-search helpers into `~/.pi/agent/extensions/pam/src/session-search.ts`.
2. Add schema-aware parser and redacted bounded result types.
3. Register `pam_session_search`; keep `pam_session_excerpt` bounded.
4. Retain `pam_find_sessions` only as deprecated compatibility wrapper.
5. Update `~/.pi/agent/agents/session-librarian.md` to prefer the new workflow.
6. Add fixtures/unit tests.
7. Update PAM README/operator docs.

Phase 2 status: implemented. The legacy `pam_find_sessions` tool is removed from the default active tool surface; agents should use `pam_session_search` followed by `pam_session_excerpt`.
