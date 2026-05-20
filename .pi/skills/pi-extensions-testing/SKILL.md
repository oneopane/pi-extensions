---
name: pi-extensions-testing
description: Testing workflow for this pi-extensions repository. Use when running, selecting, debugging, or extending tests here, especially package tests, dummy-model deterministic Pi E2E, JSON/RPC CLI tests, Pilotty TUI smokes, and opt-in real-model canaries.
---

# Pi Extensions Testing

## Scope

Use this skill for testing work in `/Users/oneopane/Documents/code/pi-extensions`.

The repository is a Bun/TypeScript workspace for Pi extensions. Prefer narrow, deterministic test loops first; only escalate to broad suites, Pilotty, or real-model canaries when the task requires them.

## First steps

1. Confirm the repo root:
   ```bash
   pwd
   git rev-parse --show-toplevel 2>/dev/null || jj root 2>/dev/null
   ```
2. Inspect current VCS state before making test-related changes:
   ```bash
   jj status 2>/dev/null || git status --short
   ```
3. Avoid touching or committing unrelated changes. This repo often has generated `.pi/` artifacts and concurrent work in other packages.

## Test selection policy

Use the cheapest deterministic layer that proves the behavior:

1. Unit/package tests for pure logic.
2. SDK integration tests for Pi agent/tool/session behavior.
3. JSON/RPC CLI tests for real `pi` process event streams.
4. Pilotty TUI smokes for terminal/UI behavior only.
5. Real-model canaries only for provider-specific behavior.

Do not use real LLMs as the default E2E path. Use `packages/dummy-model/` unless the test specifically proves real provider behavior.

## Common commands

### Root/package scripts

From repo root:

```bash
bun run typecheck:dummy-model
bun run test:dummy-model
bun run test:dummy-model:cli   # requires pi on PATH
```

Other useful package scripts from `package.json`:

```bash
bun run test:shared
bun run test:improvement-kit
bun run test:pam
bun run test:prompt-workbench
bun run test:hunkdiff
bun run typecheck:src
bun run typecheck:test
```

Run broad root scripts only when needed:

```bash
bun run typecheck
bun run test
```

### Targeted Bun tests

Prefer package-local targeted tests while iterating:

```bash
cd packages/<pkg> && bun test test/<file>.test.ts
```

## Deterministic dummy-model E2E

`packages/dummy-model/` is the default model harness for extension E2E. It registers:

- provider: `dummy`
- model: `rulebot`
- API id: `dummy-rule-stream`

Load it explicitly; it is intentionally not auto-loaded from root config.

### JSON mode example

```bash
PI_DUMMY_RULES=packages/dummy-model/test/fixtures/basic-text.rules.json \
pi --mode json --no-session --no-extensions \
  -e ./packages/dummy-model/index.ts \
  --provider dummy --model rulebot \
  "hello"
```

### With an extension under test

```bash
PI_DUMMY_RULES=packages/<extension>/test/e2e-rules/<case>.rules.json \
pi --mode json --no-session --no-extensions \
  -e ./packages/dummy-model/index.ts \
  --extension ./packages/<extension>/index.ts \
  --provider dummy --model rulebot \
  "<prompt>"
```

Use `--extension ./packages/hunkdiff/pi-extension/index.ts` for Hunkdiff.

### Fixture rules

When authoring dummy rules:

- Put extension-specific rules under `packages/<extension>/test/e2e-rules/*.rules.json`.
- Use `callIndex` in first-turn tool-call rules so they do not match again after tool results.
- Match follow-up turns with `lastToolResult.toolName` plus `textIncludes` or `textRegex`.
- Use explicit `toolCall.id` for repeated or multi-turn tool-call fixtures.
- Avoid timestamp assertions; normalize or ignore volatile fields.

See the design package for details:

```text
docs/plans/dummy-model-extension-e2e-harness/
```

## Pilotty TUI tests

Pilotty is for terminal/UI smoke coverage, not exhaustive semantic assertions.

Use the existing dummy smoke:

```bash
bash scripts/dummy-model-pilotty-smoke.sh
```

Use the generalized extension smoke when requested:

```bash
bash scripts/pi-extensions-pilotty-e2e.sh
```

Guidelines:

- Prefer stable string assertions over full-screen golden snapshots.
- Set `LOG_DIR` to a temp or ignored path if needed.
- Do not commit generated `.pi/...` logs, screenshots, SQLite files, or debug JSONL.
- Use `KEEP_SESSIONS=1` only for manual debugging.

## Real-model canaries

Real models are opt-in canaries, not the default loop. Use them only for provider-specific behavior such as:

- Prompt Workbench Codex structured-output payload/tool-choice behavior.
- Real provider auth/config behavior.
- Real provider streaming or network abort quirks.
- Model-specific tool-choice behavior.

Prompt Workbench canary:

```bash
bash scripts/prompt-workbench-pilotty-e2e.sh
```

Only run canaries when the user explicitly asks or the task cannot be proven with dummy-model.

## Generated artifact hygiene

Before committing, check for generated artifacts:

```bash
jj status 2>/dev/null || git status --short
```

Common generated paths to avoid committing:

```text
.pi/dummy-model/pilotty-logs/
.pi/pi-extensions-e2e-logs/
.pi/prompt-workbench/debug/
.pi/tmp-fixtures/
```

If generated files appear, either remove them when safe or leave them uncommitted and call them out.

## Validation checklist

Before reporting success:

- [ ] Ran the narrowest relevant test command.
- [ ] Reported skipped tests or missing external tools (`pi`, `pilotty`, `jq`).
- [ ] Did not use a real model unless the task required a canary.
- [ ] Did not commit generated `.pi/` artifacts.
- [ ] Kept unrelated worktree changes untouched.
