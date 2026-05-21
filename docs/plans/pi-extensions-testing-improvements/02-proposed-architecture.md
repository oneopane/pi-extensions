# 02 — Proposed Architecture

## Goals

1. Restore a green root baseline.
2. Make default model-dependent tests deterministic and auth-free.
3. Provide reusable SDK/JSON/RPC helpers so package tests stop duplicating child-process and JSONL logic.
4. Keep Pilotty as a small terminal smoke layer, not the main semantic assertion layer.
5. Preserve real-model canaries only for provider-specific behavior.
6. Prevent generated `.pi/**` artifacts from entering commits.
7. Make CI incremental, deterministic by default, and ready to add optional canaries.
8. Add coverage reporting and gap analysis without prematurely enforcing unstable thresholds.

## Non-goals

- Do not replace Bun test or TypeScript.
- Do not add dummy-model to root `pi.extensions`.
- Do not make real LLMs part of default E2E or CI.
- Do not hide PAM public contract regressions with blanket quarantine.
- Do not turn Pilotty into full-screen golden snapshot testing.

## Layered test architecture

```mermaid
flowchart TD
  A[Unit/package tests\ncd packages/<pkg> && bun test test]
  B[SDK integration\nDefaultResourceLoader + SessionManager]
  C[JSON/RPC CLI process tests\nreal pi process + JSONL assertions]
  D[Pilotty TUI smokes\nvisible strings + screenshots]
  E[Real-model canaries\nmanual/scheduled/provider-specific]

  A --> B --> C --> D --> E

  subgraph Default CI after PAM green
    A
    B
    C
  end

  subgraph Optional/manual
    D
    E
  end
```

Use the cheapest deterministic layer that proves the behavior. Move semantic assertions down the ladder whenever possible.

## Baseline restoration architecture

Before new broad coverage, restore the root gates:

```text
bun run typecheck:src        # already green
bun run typecheck:test:pam   # currently red
bun run test:pam             # currently red
bun run typecheck            # blocked by PAM test typecheck
bun run test                 # blocked by PAM tests
```

### PAM stabilization approach

PAM should be stabilized in four tracks:

1. **Type drift fixes** — update tests to current public/internal types without changing runtime behavior.
2. **Fixture builders** — centralize durable runtime fixture creation so tests seed valid typed agent definitions, manifests, events, ProgramRuns, NodeRuns, attention items, budgets, relations, and completion refs.
3. **Contract classification** — classify red tests using `packages/pam/docs/pam_rlm_ralph_test_quarantine.md` before deleting or quarantining anything.
4. **Green-gate proof** — run `typecheck:test:pam`, targeted test clusters, then full `test:pam` and root gates.

Do not add new PAM E2E until these are green or until a failing test has been explicitly classified with replacement coverage.

## Shared test helper architecture

Add test-only helpers that package tests can import. Candidate location is root `test/` because `test/helpers.ts` already exists and most package test tsconfigs include it or `../../test/**/*.d.ts`. If implementation agents need TS typechecking for new helpers in Hunkdiff or dummy-model, add package-local `tsconfig.test.json` include entries as a separate atomic step.

Recommended helper modules:

| Helper | Responsibility | Existing seed |
| --- | --- | --- |
| `test/helpers.ts` | Keep `withEnv`, `fakePi`; optionally re-export shared test helpers. | Current root helper. |
| `test/pi-isolation.ts` | Create temp `PI_CODING_AGENT_DIR`, session dirs, stores, log dirs, `NO_COLOR=1`, cleanup. | Patterns in Pilotty scripts and dummy SDK tests. |
| `test/pi-jsonl.ts` | Parse JSONL, ignore non-JSON lines if needed, normalize volatile fields, assert subsequences. | `packages/dummy-model/test/cli-smoke.test.ts`. |
| `test/pi-rpc-process.ts` | Spawn `pi --mode rpc`, send JSONL commands, wait for responses/events, kill on timeout. | `packages/shared/test/pi-rpc-smoke.test.ts`. |
| `test/dummy-pi.ts` | Build explicit dummy-model CLI args/env for JSON/RPC/Pilotty tests. | `packages/dummy-model/README.md`; dummy RFC. |
| `test/pi-sdk-session.ts` | Create `DefaultResourceLoader` + `createAgentSession` test sessions with additional extensions. | `packages/dummy-model/test/sdk-integration.test.ts`. |

These helpers should be test-only and must not become production dependencies.

## Deterministic model-dependent E2E

Default command shape:

```bash
PI_DUMMY_RULES=<fixture>.rules.json \
pi --mode json --no-session --no-extensions \
  -e ./packages/dummy-model/index.ts \
  --extension ./packages/<extension>/index.ts \
  --provider dummy --model rulebot \
  "<prompt>"
```

For Hunkdiff use:

```text
--extension ./packages/hunkdiff/pi-extension/index.ts
```

Fixture principles:

- Keep fixtures near the package tests that use them, e.g. `packages/hunkdiff/test/e2e-rules/*.rules.json`.
- Use `callIndex` for first-turn tool calls to avoid repeated matches.
- Match follow-up turns with `lastToolResult.toolName` and stable text/regex predicates.
- Use explicit `toolCall.id` in repeated or multi-turn tool fixtures.
- Avoid timestamp/session-id assertions; normalize volatile fields.

## SDK integration layer

SDK tests should verify Pi runtime semantics without spawning a CLI process. Use `DefaultResourceLoader`, `SessionManager.inMemory`, `SettingsManager.inMemory`, `AuthStorage`, and `ModelRegistry`.

Primary assertions:

- extension/provider/tool registration after `resourceLoader.reload()`,
- `modelRegistry.find("dummy", "rulebot")` succeeds,
- `session.prompt(...)` emits expected `message_update` and `tool_execution_*` events,
- final `session.messages` contains deterministic roles and content,
- abort tests finish under a bounded timeout.

Recommended first vertical slice: Hunkdiff `hunk_session_list` tool-call loop with dummy-model and no live Hunk session required.

## JSON/RPC CLI layer

JSON/RPC tests should spawn real `pi` and assert process/event protocol:

- JSON mode exits with code 0 on happy path.
- RPC mode returns `{ type: "response", success: true }` for commands.
- Event streams include expected semantic subsequences.
- Child processes are killed on timeout/failure.
- stderr is captured in failure messages.

Use this layer for command discovery, process integration, JSONL event shape, and abort protocol. Do not use it for full TUI behavior.

## Pilotty TUI layer

Pilotty should cover terminal-specific behavior only:

- startup/no-model warning,
- command completion discovery,
- form collect cancel and editor safety,
- small deterministic dummy-model response visibility,
- optional deterministic dummy-model tool-call visibility,
- interrupt gesture returning the TUI to usable state,
- screenshot/log capture for debugging.

Assertions should be stable visible strings, not full-screen golden snapshots. Keep per-step full JSON snapshots as artifacts only.

## Real-model canary boundary

Real-model canaries are opt-in. They prove behavior dummy-model cannot prove:

| Canary | Why dummy-model is insufficient | Default? |
| --- | --- | --- |
| Prompt Workbench Codex structured output | Provider-specific `openai-codex-responses` payload hook, named `tool_choice`, and actual provider tool-call message shape. | No |
| Hunkdiff real model tool choice | Whether a real model follows prompt/tool-choice behavior. Dummy already proves Pi tool execution. | No |
| Real provider interrupt | Network/provider streaming abort quirks. Dummy proves Pi UI/agent abort mechanics. | No |

Rename or supplement `RUN_MODEL_TESTS=1` with a clearer gate such as `RUN_REAL_MODEL_CANARIES=1` so default deterministic E2E does not imply real model use.

## Generated artifact hygiene architecture

Current scripts should be changed from tracked-only mutation checks to full status guards.

Recommended components:

1. **Generated path registry** — script-local or shared list:
   ```text
   .pi/dummy-model/pilotty-logs/
   .pi/pi-extensions-e2e-logs/
   .pi/prompt-workbench/debug/
   .pi/prompt-workbench/e2e-logs/
   .pi/tmp-fixtures/
   ```
2. **Status snapshot helper** — capture `jj status` if available, otherwise `git status --porcelain --untracked-files=all`, optionally scoped to generated paths.
3. **Pre/post comparison** — compare full status, not only `git diff --name-only`.
4. **Generated-add guard** — fail if generated paths appear as added/tracked even if ignored by `.gitignore`.
5. **CI log location override** — default CI `LOG_DIR` to `$RUNNER_TEMP/...` or another temp dir outside the repo where practical.

Do not ignore all `.pi/**` because `.pi/skills/pi-extensions-testing/SKILL.md` is a tracked repository asset.

## CI architecture

No CI workflow exists today. Recommended GitHub Actions-compatible design, keeping provider configurable:

```mermaid
flowchart LR
  I[install: checkout + setup bun + bun install --frozen-lockfile]
  S[typecheck:src]
  T[typecheck:test]
  P[package unit matrix]
  C[CLI/RPC deterministic smokes]
  H[Pilotty deterministic smoke optional]
  R[real-model canaries manual/scheduled]

  I --> S --> T --> P --> C
  C -. optional when pilotty installed .-> H
  H -. manual/secrets .-> R
```

Default required jobs after PAM green:

- `bun run typecheck`,
- `bun run test`,
- `bun run test:dummy-model:cli` when `pi` is installed,
- `bun run test:pi-rpc` when `pi` is installed,
- generated artifact/status guard.

Before PAM is green, CI can be introduced as non-blocking or with a temporary allowed-failure PAM stabilization job, but the desired final state is a fully required deterministic gate.

## Coverage architecture

Start with reporting only:

- Add package-local coverage commands rather than a single root coverage run that may load other packages through root package-load smoke.
- Archive coverage outputs per package.
- Exclude generated `.pi/**`, logs, fixtures generated at runtime, and external process artifacts.
- Do not add thresholds until:
  - `bun run typecheck` is green,
  - `bun run test` is green,
  - coverage baselines are captured for at least one stable run,
  - package owners agree on meaningful thresholds.

Initial useful thresholds can be targeted to critical pure logic packages (`shared`, `dummy-model`, `hunkdiff`) before PAM because PAM has wider integration-heavy surfaces.

## Package-specific proposed testing architecture

### Dummy-model

Make dummy-model both a tested package and the deterministic model provider for other package E2E. Keep its own tests focused on rule parsing/matching/stream semantics and use extension tests to prove integration.

### Hunkdiff

Add one deterministic vertical slice:

```text
dummy-model rule -> toolCall hunk_session_list -> Hunkdiff tool executes -> dummy-model final text
```

Run it in SDK and JSON/RPC layers. Keep real Hunk daemon behavior in unit/mocked CLI tests or manual/live-Hunk sessions.

### Improvement Kit

Move broad Pilotty command assertions down into JSON/RPC where possible. Keep Pilotty only for form UI cancellation and command completion smoke.

### PAM

Stabilize first. Then add compact API and model-backed coverage only where it protects current public behavior.

### Prompt Workbench

Keep Codex-specific canary. Use unit/process tests for command registration, recipe doctor, export/privacy, no-submit boundary, unsupported-model preflight, and mock/fixture structured output.

### Shared

Own cross-package test harnesses and keep package-load/RPC smoke as root manifest contract tests.

## Alternatives and tradeoffs

### Alternative: default real-model E2E

Rejected. It is auth-dependent, expensive, flaky, and duplicates behavior dummy-model can prove deterministically.

### Alternative: add dummy-model to root manifest

Rejected. It would alter user-facing package behavior and contradict existing dummy-model explicit-load policy.

### Alternative: Pilotty golden snapshots

Rejected. Full-screen snapshots are brittle. Use stable string assertions and save full snapshots only as debugging artifacts.

### Alternative: quarantine all failing PAM tests

Rejected. The PAM quarantine policy forbids hiding public contract regressions. Classification is required before quarantine/delete decisions.

### Alternative: coverage thresholds immediately

Rejected. Current root test gate is red; thresholds would create noisy failure modes. Start with reporting.
