# Open Questions

## Blocking questions

No blocking questions for this RFC. The requested target directory did not exist, required files were present, and the handoff was consistent with current code and command outputs.

## Non-blocking questions

1. **CI provider:** Should the initial CI workflow target GitHub Actions, or should scripts stay provider-neutral until a CI platform is confirmed?
2. **PAM remediation ownership:** Should PAM baseline restoration be a dedicated stabilization PR/plan before any helper/E2E work, or can independent helper/hygiene tasks proceed in parallel?
3. **Generated log location:** Should CI force `LOG_DIR` outside the repo by default, or keep repo-local ignored `.pi/...` logs with stronger status guards?
4. **Coverage thresholds:** After reporting is added, which packages should receive thresholds first? Candidates: `shared`, `dummy-model`, `hunkdiff` before PAM.
5. **Real canary wrapper:** Should real-model canaries remain individual scripts, or should a single `scripts/pi-extensions-real-canaries.sh` wrapper be added?
6. **PAM quarantine tolerance:** For stale PAM tests that encode obsolete private details, should implementation agents rewrite immediately, quarantine with replacement coverage, or split a dedicated PAM stabilization RFC?
7. **Dummy-model test typecheck:** Should root `typecheck:test` include a new `typecheck:test:dummy-model` script, or is Bun test compilation sufficient for that package?
8. **Pilotty in CI:** Is `pilotty` stable/available enough in the target CI environment to run deterministic TUI smokes as required, or should they remain manual/nightly?
9. **Hunkdiff live daemon coverage:** Is mocked CLI plus dummy-model tool-call coverage sufficient for default CI, with live Hunk daemon checks manual only?
10. **Coverage output format:** Should coverage reports be plain Bun summaries, LCOV artifacts, or both?

## Assumptions to validate during implementation

- GitHub Actions is acceptable if no other CI provider is specified.
- `pi` can be installed or resolved reliably in CI for JSON/RPC tests.
- Default deterministic CI must not require real provider credentials.
- Existing test frameworks and repo patterns are preferred over adding new frameworks.
