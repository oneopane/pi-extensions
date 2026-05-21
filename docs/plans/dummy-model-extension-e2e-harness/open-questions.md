# Open Questions

## Blocking questions

None. The required handoff evidence was consistent with the current codebase, and the target RFC directory did not collide with existing work.

## Non-blocking questions

### Q1 — Should this RFC update `docs/plans/deterministic-dummy-model/` instead?

Recommendation: no. Keep `docs/plans/deterministic-dummy-model/` as the canonical package/provider implementation history, and keep this RFC as a follow-on harness integration design.

### Q2 — Should dummy-model ever be added to root `pi.extensions`?

Recommendation: no for now. Explicit loading keeps test-only provider registration isolated and matches the current README. Revisit only if local developer ergonomics become more important than isolation.

### Q3 — Should `PI_DUMMY_TRACE` support writing to a trace file?

Recommendation: not required for the first harness migration. Stderr is enough for local debugging; script-level logs can capture stderr. A trace file may help later for Pilotty artifacts if normalized.

### Q4 — Should rule regexes be validated at parse time?

Recommendation: yes as optional hardening, not a harness blocker. Current `matchesRegex` constructs `new RegExp(pattern)` during matching, so invalid regexes fail at provider time. Parse-time validation would improve fixture authoring errors.

### Q5 — Should `defaults.usage` be applied in provider output?

Recommendation: yes if tests need usage assertions. Current provider always uses zero usage from `createEmptyUsage()`. Until implemented, tests should ignore usage or assert zero usage only.

### Q6 — Should dummy tool-call IDs include turn/call index?

Recommendation: probably yes eventually. Current default ids derive from action index, so repeated first-action tool calls can reuse `dummy_call_0001` across turns. Immediate mitigation: use explicit `toolCall.id` in multi-turn fixtures.

### Q7 — Should there be a shared fixture convention per extension?

Recommendation: yes. Use `packages/<extension>/test/e2e-rules/*.rules.json` for extension-specific fixtures and `packages/dummy-model/test/fixtures/*.rules.json` for shared examples/contract fixtures.

### Q8 — Should Pilotty E2E assertions use normalized snapshots?

Recommendation: use stable string assertions plus saved snapshots, not strict full-screen golden snapshots. Normalize timestamps/session ids for any JSON artifacts.

### Q9 — How much live Hunk session behavior should be simulated with dummy-model?

Recommendation: dummy-model should force calls to the real Hunkdiff Pi tools, but it should not simulate live Hunk desktop state. Tool results can be asserted as bounded success/empty-session behavior. Separate Hunk integration tests should cover actual live Hunk windows when available.

### Q10 — Should Prompt Workbench have dummy-driven model tests?

Recommendation: only for seams that do not claim Codex provider behavior. The Codex structured-output path must remain a real canary because current code intentionally selects the `openai-codex-responses` adapter and asserts provider payload/tool-choice behavior.

### Q11 — Should default CI run Pilotty tests?

Recommendation: not initially. Run SDK and JSON/RPC dummy tests by default where `pi` is available. Keep Pilotty smokes manual, nightly, or opt-in until the environment proves stable.

### Q12 — Should generated `.pi/...` logs be gitignored or redirected?

Recommendation: ensure implementation PRs either confirm `.pi/` artifacts are ignored or set `LOG_DIR` to a temp directory in CI. Scripts should continue checking that tracked source files are not mutated.
