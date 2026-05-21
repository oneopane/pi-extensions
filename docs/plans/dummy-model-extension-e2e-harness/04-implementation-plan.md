# 04 — Atomic Implementation Plan

This plan is for future coding agents. Do not implement it as part of this RFC-only session.

## Phase 0 — Preflight and guardrails

1. **Confirm repository state and tools**
   - Run: `pwd`, `git rev-parse --show-toplevel`, `command -v bun`, `command -v pi`, and optionally `command -v pilotty`.
   - Acceptance: implementation notes record tool availability and no source changes.

2. **Confirm dummy-model contract still matches this RFC**
   - Read `packages/dummy-model/README.md`, `index.ts`, `src/config.ts`, `src/provider.ts`, `src/matcher.ts`, `src/schema.ts`, and tests.
   - Acceptance: no contradictions with provider/model names, rule loading, and action semantics.

3. **Preserve explicit-load policy**
   - Do not add `packages/dummy-model/index.ts` to root `pi.extensions`.
   - Acceptance: root package continues to auto-load only user-facing extensions.

4. **Define generated artifact policy**
   - Ensure E2E scripts write logs under `.pi/...` or a caller-provided `LOG_DIR`.
   - Ensure generated logs are ignored or documented as untracked artifacts.
   - Acceptance: default test runs do not modify tracked repository files.

## Phase 1 — Shared deterministic harness helpers

5. **Add a dummy Pi CLI argument builder**
   - Location: test-only helper, e.g. `packages/shared/test/dummy-model-harness.ts` or `packages/dummy-model/test/harness/cli.ts`.
   - Inputs: `rootDir`, `ruleFile`, `extensionPaths`, `provider`, `model`, `mode`, `prompt`, `tools`, `noSession`.
   - Output: `command`, `args`, and `env` for spawning Pi.
   - Acceptance: unit test asserts the command includes `--no-extensions`, `-e ./packages/dummy-model/index.ts`, `--provider dummy`, and `--model rulebot`.

6. **Add isolated environment helper**
   - Inputs: `logDir` and optional extension-specific store env.
   - Outputs: `PI_CODING_AGENT_DIR`, `PI_CODING_AGENT_SESSION_DIR`, `PI_DUMMY_RULES`, `NO_COLOR=1`, and extension stores.
   - Acceptance: helper creates no files except requested temp/log directories.

7. **Add JSONL event parser and normalizer**
   - Parse stdout lines as JSON.
   - Normalize or omit timestamps, session ids, absolute log paths, and transient progress text.
   - Acceptance: tests can assert event subsequences by type and stable payload fields.

8. **Add RPC process helper**
   - Spawn `pi --mode rpc` with dummy args.
   - Send JSONL commands.
   - Collect events until `agent_end`, error, or timeout.
   - Support abort command testing.
   - Acceptance: helper can reproduce existing dummy-model RPC smoke behavior.

## Phase 2 — Fixture conventions

9. **Create extension fixture directories only where needed**
   - Start with `packages/hunkdiff/test/e2e-rules/` for tool-call loop coverage.
   - Do not create empty fixture directories for every package.
   - Acceptance: new fixtures are referenced by tests in the same package.

10. **Add Hunkdiff tool-call fixture**
    - First rule emits `hunk_session_list` tool call with explicit id.
    - Second rule matches `lastToolResult.toolName: "hunk_session_list"` and emits deterministic final text.
    - Acceptance: fixture parses with dummy-model parser and does not rely on real Hunk sessions being present.

11. **Add delayed abort fixture**
    - Rule matches a prompt such as `interrupt me` and delays before text.
    - Keep delay short enough for tests but long enough to deliver abort reliably.
    - Acceptance: SDK/RPC abort tests can deterministically produce `aborted`.

12. **Add provider error/no-match fixture if needed**
    - Use scripted `{ "error": { "message": "..." } }` for error UI assertions.
    - Prefer no-match diagnostics only when testing fixture debugging.
    - Acceptance: JSON/RPC tests assert deterministic provider error fields.

## Phase 3 — SDK integration tests

13. **Extract or duplicate the existing createDummySession pattern**
    - Based on `packages/dummy-model/test/sdk-integration.test.ts`.
    - Load dummy-model and extension under test through `DefaultResourceLoader`.
    - Use in-memory session/settings and temp auth/model registry files.
    - Acceptance: test can select `modelRegistry.find("dummy", "rulebot")`.

14. **Add Hunkdiff SDK tool-call test**
    - Load dummy-model + Hunkdiff extension.
    - Active tools include `hunk_session_list`.
    - Prompt matches fixture.
    - Assert `tool_execution_start:hunk_session_list`, `tool_execution_end:hunk_session_list`, and deterministic final assistant text.
    - Acceptance: passes without a real model and without live Hunk sessions.

15. **Add abort SDK test**
    - Use delayed fixture.
    - Prompt and abort via session/AbortSignal pathway available in the SDK.
    - Assert final assistant message or event indicates `aborted`.
    - Acceptance: deterministic and under a short timeout.

16. **Add extension-specific SDK tests only when meaningful**
    - PAM: model-backed run/resume flows if they can be driven with a dummy fixture.
    - Prompt Workbench: only seams that do not require Codex-specific adapter behavior.
    - Acceptance: each test protects a real extension behavior, not dummy-model itself.

## Phase 4 — JSON/RPC CLI tests

17. **Add JSON mode Hunkdiff tool-call test**
    - Spawn real `pi --mode json` with dummy-model + Hunkdiff.
    - Parse JSONL stdout.
    - Assert semantic event subsequence: `agent_start`, `message_update` toolcall, `tool_execution_start`, `tool_execution_end`, final text, `agent_end`.
    - Acceptance: gated only on `pi` availability if necessary; no real model.

18. **Add RPC prompt test for tool-call loop**
    - Spawn `pi --mode rpc` with same fixture.
    - Send `{ "id": "prompt-1", "type": "prompt", "message": "..." }`.
    - Assert response success and event subsequence.
    - Acceptance: deterministic under timeout.

19. **Add RPC abort test**
    - Spawn `pi --mode rpc` with delayed fixture.
    - Send prompt, then abort according to Pi RPC protocol if supported by current docs/runtime.
    - Assert abort/cancel response and no hanging process.
    - Acceptance: test reliably exits and cleans child process.

20. **Add CLI command tests where appropriate**
    - Use no model for pure command paths.
    - Use dummy only when a command invokes model/tool behavior.
    - Acceptance: command tests assert stable output/events without terminal automation.

## Phase 5 — Pilotty script migration

21. **Preserve existing command/no-model Pilotty coverage**
    - Keep `scripts/pi-extensions-pilotty-e2e.sh` startup no-model warning and command discovery checks.
    - Acceptance: command tests still pass without loading dummy-model.

22. **Add deterministic dummy model session to Pilotty script**
    - Spawn a new session with dummy-model + Hunkdiff and `PI_DUMMY_RULES` pointing at the Hunkdiff fixture.
    - Prompt for `hunk_session_list`.
    - Wait for deterministic final text or visible tool row.
    - Acceptance: default script covers a model tool-call path without `RUN_MODEL_TESTS=1`.

23. **Add deterministic interrupt session to Pilotty script**
    - Spawn dummy-model with delayed fixture.
    - Type interrupt prompt.
    - Send Escape and/or Ctrl+C.
    - Assert working/generating state clears or prompt becomes usable.
    - Acceptance: default script covers UI interrupt mechanics without a real model.

24. **Keep Pilotty assertions coarse**
    - Assert visible stable strings, not full terminal snapshots.
    - Save full snapshots for manual debugging.
    - Acceptance: fewer timing-sensitive failures.

25. **Avoid generated log regressions**
    - Verify script still compares tracked git diff before/after.
    - Ensure fixtures generated under `LOG_DIR`, not source.
    - Acceptance: script fails if tracked files change unexpectedly.

## Phase 6 — Real canary split

26. **Rename real model gate**
    - Replace or supplement `RUN_MODEL_TESTS=1` with clearer names such as `RUN_REAL_MODEL_CANARIES=1`.
    - Acceptance: default deterministic run does not use `MODEL` or real auth.

27. **Preserve Hunkdiff real model canary if desired**
    - Scope: prove a real model honors a prompt to call `hunk_session_list`.
    - Acceptance: canary is skipped by default and labeled as provider/model behavior.

28. **Preserve Prompt Workbench Codex script as canary**
    - Keep `scripts/prompt-workbench-pilotty-e2e.sh` opt-in.
    - Document required `CODEX_MODEL`, auth, and debug expectations.
    - Acceptance: no default CI dependency on Codex.

29. **Create optional canary wrapper script**
    - Example: `scripts/pi-extensions-real-canaries.sh` that calls Hunkdiff and Prompt Workbench canaries when env gates are set.
    - Acceptance: one entry point for expensive/flaky provider checks.

## Phase 7 — Root scripts and docs

30. **Add root deterministic scripts**
    - Candidate names:
      - `test:extensions:dummy-cli`
      - `test:extensions:pilotty`
      - `test:extensions:real-canaries`
    - Acceptance: names clearly distinguish deterministic vs real-provider tests.

31. **Update package READMEs**
    - Add copy-paste dummy E2E invocation examples where helpful.
    - Link this RFC and fixture conventions.
    - Acceptance: extension authors know where to put rules and how to run tests.

32. **Update dummy-model README**
    - Add harness guidance without changing provider behavior.
    - Acceptance: README explains dummy-model is the default extension E2E model but remains explicit-load only.

33. **Document canary policy**
    - Add a short section to relevant docs/scripts explaining why real canaries remain opt-in.
    - Acceptance: future agents do not delete or overuse real canaries by mistake.

## Phase 8 — Optional dummy-model hardening

Do these only if implementation tests prove they matter.

34. **Apply `defaults.usage`**
    - Parse and apply usage defaults from rule file into assistant messages.
    - Acceptance: unit tests prove stable usage fields and zero defaults remain unchanged.

35. **Add stable clock option**
    - Support env/test config for deterministic assistant timestamps or ensure all harness assertions normalize timestamps.
    - Acceptance: snapshots do not flake on timestamps.

36. **Prevalidate regexes**
    - Validate `lastUserRegex` and `lastToolResult.textRegex` during parse.
    - Acceptance: invalid regex errors include rule id/path before provider matching.

37. **Broaden default tool-call ids**
    - Include turn/call context or document fixture authors must set ids for repeated calls.
    - Acceptance: multi-turn repeated tool-call fixture has unique ids without manual ids, or docs/tests prove manual ids are enough.

## Implementation agent checklist

- [ ] No external model API is required for default E2E tests.
- [ ] Dummy-model remains explicit-load only.
- [ ] Test helpers isolate Pi home, session dirs, and extension stores.
- [ ] Rule fixtures use `callIndex` for multi-turn loops.
- [ ] JSON/RPC assertions normalize timestamps and volatile ids.
- [ ] Pilotty tests assert stable visible strings only.
- [ ] Default model-dependent Hunkdiff tool-call coverage uses dummy-model.
- [ ] Default cancellation/abort coverage uses dummy-model delay/abort behavior.
- [ ] Real model canaries are explicitly gated and documented.
- [ ] Scripts do not mutate tracked repository files.
- [ ] Each PR has a small independent acceptance test.
