# Evidence

## Repository and collision checks

Commands run from `/Users/oneopane/Documents/code/pi-extensions`:

```bash
pwd && (git rev-parse --show-toplevel 2>/dev/null || jj root 2>/dev/null || pwd)
```

Observed:

```text
/Users/oneopane/Documents/code/pi-extensions
/Users/oneopane/Documents/code/pi-extensions
```

Directory checks observed:

```text
docs/plans exists
target missing
deterministic-dummy-model exists
```

`docs/plans/deterministic-dummy-model/` was inspected. It is the package-level RFC/history for creating the deterministic dummy model. Because the requested design is a follow-on harness integration, this RFC uses the requested new slug `dummy-model-extension-e2e-harness` instead of updating the existing package design directory.

## Required files read first

The following required files were read before drafting conclusions:

- `packages/dummy-model/README.md`
- `packages/dummy-model/index.ts`
- `packages/dummy-model/src/config.ts`
- `packages/dummy-model/src/provider.ts`
- `packages/dummy-model/src/matcher.ts`
- `packages/dummy-model/src/schema.ts`
- `packages/dummy-model/src/rules.ts`
- `packages/dummy-model/test/sdk-integration.test.ts`
- `packages/dummy-model/test/cli-smoke.test.ts`
- `packages/dummy-model/test/stream.test.ts`
- `packages/dummy-model/test/matcher.test.ts`
- `packages/dummy-model/test/schema.test.ts`
- `packages/dummy-model/test/fixtures/basic-text.rules.json`
- `packages/dummy-model/test/fixtures/tool-read.rules.json`
- `scripts/dummy-model-pilotty-smoke.sh`
- `scripts/pi-extensions-pilotty-e2e.sh`
- `package.json`

Additional related files inspected for canary boundaries and extension surfaces:

- `docs/plans/deterministic-dummy-model/README.md`
- `docs/plans/deterministic-dummy-model/01-context-and-existing-system.md`
- `docs/plans/deterministic-dummy-model/02-proposed-architecture.md`
- `docs/plans/deterministic-dummy-model/04-implementation-plan.md`
- `docs/plans/deterministic-dummy-model/05-testing-rollout-and-risks.md`
- `docs/plans/deterministic-dummy-model/decision-log.md`
- `docs/plans/deterministic-dummy-model/open-questions.md`
- `docs/plans/deterministic-dummy-model/evidence.md`
- `packages/hunkdiff/pi-extension/index.ts`
- `packages/improvement-kit/src/commands/feedbackCommands.ts`
- `packages/improvement-kit/src/commands/formCommands.ts`
- `packages/pam/src/registerUi.ts` via targeted symbol search
- `packages/prompt-workbench/model.ts`
- `scripts/prompt-workbench-pilotty-e2e.sh`

## Verification commands run

Tool availability plus dummy-model typecheck/tests:

```bash
command -v bun && command -v pi || true && command -v pilotty || true \
  && bun run typecheck:dummy-model \
  && bun run test:dummy-model
```

Observed summary:

```text
/opt/homebrew/bin/bun
/opt/homebrew/bin/pi
/opt/homebrew/bin/pilotty
$ tsc -p packages/dummy-model/tsconfig.json
$ cd packages/dummy-model && bun test test
11 pass
2 skip
0 fail
Ran 13 tests across 5 files.
```

CLI smoke verification:

```bash
bun run test:dummy-model:cli
```

Observed summary:

```text
$ cd packages/dummy-model && PI_DUMMY_MODEL_CLI_SMOKE=1 bun test test/cli-smoke.test.ts
2 pass
0 fail
Ran 2 tests across 1 file.
```

Pilotty smoke was not re-run in this session to avoid creating additional generated terminal artifacts. The script itself was inspected and prior handoff evidence reported a successful run with expected response `Hello from the deterministic dummy model.`

## Exact file and symbol references

### Provider/model registration

`packages/dummy-model/index.ts`:

- Lines 5-8: extension factory and `pi.registerProvider("dummy", ...)`.
- Lines 12-17: provider/model API `DUMMY_API` and model id `rulebot`.
- Line 25: `streamSimple: createDummyStream(config)`.

`packages/dummy-model/src/provider.ts`:

- Line 15: `export const DUMMY_API = "dummy-rule-stream" as Api`.

`packages/dummy-model/README.md`:

- Lines 5-11: documents provider `dummy`, model `rulebot`, API `dummy-rule-stream`, and normal provider/agent/tool loop.

### Explicit loading and root non-auto-load

`packages/dummy-model/README.md`:

- Lines 13-23: states package is intentionally not auto-loaded and shows explicit `pi --no-extensions -e ./packages/dummy-model/index.ts --provider dummy --model rulebot`.

`package.json`:

- Lines 15-21: root `pi.extensions` includes Improvement Kit, PAM, Prompt Workbench, and Hunkdiff only.
- Lines 50-52: root scripts include `typecheck:dummy-model`, `test:dummy-model`, and `test:dummy-model:cli`.

### Rule loading

`packages/dummy-model/src/config.ts`:

- Lines 11-20: `loadDummyModelConfig` loads/parses configured rule file or captures `loadError`.
- Lines 23-30: `resolveRuleFilePath` checks `PI_DUMMY_RULES`, then `.pi/dummy-model/rules.json`, then returns `undefined`.

`packages/dummy-model/README.md`:

- Lines 25-38: documents `PI_DUMMY_RULES`, conventional fallback, and no-rule fallback response.

### Provider stream behavior

`packages/dummy-model/src/provider.ts`:

- Lines 17-26: `createEmptyUsage` returns zero usage/cost.
- Lines 28-52: `emitActions` dispatches text, thinking, toolCall, error, and delay actions, and defaults stop reason to `toolUse` when a tool call is emitted.
- Lines 54-70: `delay` is abort-aware.
- Lines 72-89: `emitText` event order.
- Lines 91-108: `emitThinking` event order.
- Lines 110-128: `emitToolCall` event order and default id `dummy_call_0001` style.
- Lines 130-178: `createDummyStream` creates assistant message, selects rule, emits fallback text, emits done/error, and uses `Date.now()` timestamp.

### Rule matching

`packages/dummy-model/src/matcher.ts`:

- Lines 28-58: `summarizeContext` extracts message count, call index, latest user/assistant text, latest tool result, and tool names.
- Lines 61-73: `selectRule` uses `findIndex` for first-match-wins and returns deterministic no-match reason.
- Lines 79-97: `matchesRule` implements supported predicates.
- Lines 112-115: `matchesRegex` creates `new RegExp(pattern)` during matching.

### Rule schema and validation

`packages/dummy-model/src/schema.ts`:

- Lines 3-18: `DummyRuleFile` and `DummyRuleDefaults`, including `defaults.usage`.
- Lines 21-39: `DummyRule` and `DummyRuleMatcher`.
- Lines 41-46: `DummyResponseAction` union for `text`, `thinking`, `toolCall`, `error`, and `delayMs`.
- Lines 157-180: action validation requires exactly one action key.

`packages/dummy-model/src/rules.ts`:

- Lines 8-24: `parseRuleFile` parses JSON, validates schema, validates unique ids, and returns `ruleIds`.
- Lines 27-41: duplicate rule id validation.

### Existing tests

`packages/dummy-model/test/sdk-integration.test.ts`:

- Lines 31-60: `createDummySession` sets `PI_DUMMY_RULES`, uses `DefaultResourceLoader`, `createAgentSession`, in-memory managers, and selects `dummy/rulebot`.
- Lines 63-85: deterministic text SDK test.
- Lines 87-110: deterministic tool-call loop with `read` tool and expected messages.

`packages/dummy-model/test/cli-smoke.test.ts`:

- Line 5: gated by `PI_DUMMY_MODEL_CLI_SMOKE=1`.
- Lines 60-87: JSON mode smoke with event assertions.
- Lines 89-112: RPC mode smoke with prompt command and event assertions.

`packages/dummy-model/test/stream.test.ts`:

- Lines 27-40: chunked text.
- Lines 43-64: thinking/tool-call event sequences and `toolUse` done reason.
- Lines 67-80: provider error and abort during delayed response.

`packages/dummy-model/test/matcher.test.ts`:

- Lines 33-39: context summary shape.
- Lines 42-53: first matching rule.
- Lines 55-63: deterministic no-match reason.

`packages/dummy-model/test/schema.test.ts`:

- Lines 6-17: valid v1 rules.
- Lines 19-30: duplicate rule id rejection.
- Lines 33-42: invalid action shape rejection.

### Existing fixtures

`packages/dummy-model/test/fixtures/basic-text.rules.json`:

- Minimal v1 rule matching `lastUserIncludes: "hello"` and returning `Hello from the deterministic dummy model.`

`packages/dummy-model/test/fixtures/tool-read.rules.json`:

- Rule `read-package` uses `callIndex: 0` and emits `read` tool call.
- Rule `after-read-package` uses `callIndex: 1` plus latest `read` tool result and emits thinking plus deterministic final text.

### Existing Pilotty scripts

`scripts/dummy-model-pilotty-smoke.sh`:

- Lines 4-8: describes real Pi TUI dummy smoke and notes SDK/JSON/RPC cover detailed behavior.
- Lines 65-69: spawns Pi with `PI_DUMMY_RULES`, explicit dummy extension, provider `dummy`, model `rulebot`, and no session/context extras.
- Lines 74-85: types `hello`, waits for deterministic response, records response snapshot.
- Lines 44-52: cleanup kills Pilotty session unless `KEEP_SESSIONS=1`.

`scripts/pi-extensions-pilotty-e2e.sh`:

- Lines 4-10: generalized extension Pilotty E2E scope.
- Lines 18-24: optional env includes `RUN_MODEL_TESTS=1` and real `MODEL`.
- Lines 43-49: isolated Pi/session/extension stores.
- Lines 136-160: base Pi spawn uses `--no-extensions` and explicit extension paths.
- Lines 189-197: lists test types covered.
- Lines 199-322: no-model and command-oriented extension coverage.
- Lines 324-373: optional real-model Hunkdiff tool-call and interrupt checks.
- Lines 375-391: privacy sentinel and tracked diff mutation boundary.

### Extension and canary surfaces

`packages/hunkdiff/pi-extension/index.ts`:

- Lines 75-244 register Hunk tools including `hunk_session_list`, `hunk_session_get`, `hunk_session_context`, `hunk_session_review`, `hunk_session_navigate`, `hunk_session_reload`, and comment tools.

`packages/improvement-kit/src/commands/feedbackCommands.ts`:

- `registerFeedbackCommands` registers `/fb`.
- `handleNote` records feedback and errors when text is missing.

`packages/improvement-kit/src/commands/formCommands.ts`:

- `registerFormCommands` registers `/form` skeleton/collect/validate.
- `handleCollect` reports submitted/invalid/cancelled form results.
- `readInput` errors with `--input path-or-json is required`.

`packages/pam/src/registerUi.ts`:

- Lines 550-596 register `/pam` and many `/pam:*` commands including `pam:status`, `pam:run`, `pam:audit`, `pam:help`, `pam:doctor`, and more.

`packages/prompt-workbench/model.ts`:

- Lines around 26-27: structured-output adapter IDs are restricted to `openai-codex-responses` and unsupported models use the Codex-only error.
- Lines around 351-359: debug logging records provider payload before/after adapter hooks.
- Lines around 414-448: final message structured extraction and manifest metadata record provider tool-choice/capture details.

`scripts/prompt-workbench-pilotty-e2e.sh`:

- Lines 4-7: explicitly a real Pi TUI script calling real models.
- Lines 80-87: spawns Codex Prompt Workbench session.
- Lines 121-136: asserts debug JSONL facts for adapter selection, payload `tool_choice`, final tool call, and structured extraction.
- Lines 169-179: unsupported-model canary asserts Codex-only error.

## Handoff verification summary

All high-confidence handoff claims were confirmed against current files:

- `dummy/rulebot` and `dummy-rule-stream` identity: confirmed.
- Real Pi provider registration through `streamSimple`: confirmed.
- `PI_DUMMY_RULES` and `.pi/dummy-model/rules.json` fallback: confirmed.
- First-match rule behavior: confirmed.
- Supported actions: confirmed.
- SDK integration through real agent/tool loop: confirmed and tests passed.
- JSON/RPC CLI smoke: confirmed and tests passed.
- Pilotty smoke script: confirmed by inspection; not rerun in this session.
- Generalized Pilotty script has optional real model checks suitable for dummy migration: confirmed.
- Real model canaries remain necessary for provider-specific behavior: confirmed by Prompt Workbench code/script.

Medium-confidence risk claims were resolved as follows:

- `Date.now()` timestamp in provider: confirmed.
- `defaults.usage` exists but is not applied by provider: confirmed.
- Default tool-call ids can repeat across turns because they derive from action index: confirmed.
- Regex patterns are compiled during matching rather than parse-time validation: confirmed.
