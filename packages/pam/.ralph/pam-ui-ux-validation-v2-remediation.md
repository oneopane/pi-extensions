# PAM UI/UX Validation v2 Remediation

Address the highest-risk deviations documented in `docs/ui-ux-validation_v2.md`.

## Goals

- Fix the Pi SessionManager execution log adapter to use documented Pi custom-entry APIs.
- Harden Flow IR validation for generated/model-authored behavior safety.
- Improve Flow IR executor primitive/failure semantics where low-risk.
- Extend budget enforcement to loop and fanout primitives where low-risk.
- Add user-facing all-branch audit access for `/pam` views if practical.
- Keep public APIs compatible and full tests green.

## Checklist

- [x] Read validation doc and identify actionable first slice.
- [x] Add Pi SessionManager `appendCustomEntry` support and conformance tests.
- [x] Harden Flow IR validation and add negative tests.
- [x] Ensure Flow IR executor emits node failure events and covers branch/map/reduce/guard/context basics.
- [x] Enforce budget consumption for `createFlow().loop()` and parallel fanout where practical.
- [x] Add all-branch audit CLI flags for topology/timeline/lineage/inspect if practical.
- [x] Run targeted tests.
- [x] Run full `bun test test`.
- [x] Run `bun run selftest`.
- [x] Run `bun run lint:artifacts` if docs/artifacts touched.

## Verification

- Started from dirty working copy containing pre-existing docs/session/settings files; remediation changes avoided editing those unrelated files.
- Targeted validation: `bun test test/execution-log.test.ts test/flow-ir.test.ts test/flow.test.ts test/durable-budget.test.ts` — PASS, 26 tests.
- Full suite: `bun test test` — PASS, 164 tests across 42 files.
- Selftest: `bun run selftest` — PASS, JSON output included `"ok": true`.
- Artifact lint: `bun run lint:artifacts` — PASS, `checked: 0`.
- Review: `jj status` still shows pre-existing unrelated dirty files plus remediation files; no commit made.

## Notes

- `ralph_start`/`ralph_done` tools are not available in this harness, so this task file records the loop manually.
- Implemented the first remediation slice for findings F-01, F-03, part of F-04, part of F-05, and F-09 from `docs/ui-ux-validation_v2.md`.
- Remaining major findings not fully resolved: standard behaviors still do not lower to Flow IR, checkpoint resume is still event-only, cross-session stitching remains incomplete, and attention/relation MeshState source-of-truth issues remain.
