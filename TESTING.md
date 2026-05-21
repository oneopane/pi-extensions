# TESTING.md

> Purpose: comprehensive testing guide. This is what agents read before writing tests, modifying test infrastructure, or debugging test failures.


### 1. Testing philosophy

- Cheapest deterministic proof first.
- Real LLMs are not default.
- Use dummy model for Pi E2E where possible.
- Package-local iteration before root-wide validation.

### 2. Test layers


#### Unit/package tests

- Pure logic.
- Package-local `bun test test`.

#### SDK integration tests

- Pi SDK behavior without needing global CLI if possible.
- Agent/session/tool behavior.

#### JSON/RPC CLI tests

- Real `pi` process event streams.
- Requires `pi` on `PATH`.

#### Pilotty TUI smokes

- Terminal/UI coverage.
- Stable string assertions, not brittle screenshots.

#### Real-model canaries

- Opt-in only.
- Provider-specific behavior only.

### 3. Root commands

```bash
bun run typecheck
bun run typecheck:src
bun run typecheck:test
bun run test
bun run test:local-gate
```

`test:local-gate` is the local deterministic CI replacement. It runs typecheck, package tests, deterministic Pi CLI/RPC smokes, and generated artifact hygiene without real model credentials.

### 4. Package commands


```bash
bun run test:shared
bun run test:improvement-kit
bun run test:pam
bun run test:prompt-workbench
bun run test:hunkdiff
bun run test:dummy-model
```


```bash
bun run typecheck:shared
bun run typecheck:improvement-kit
bun run typecheck:pam
bun run typecheck:prompt-workbench
bun run typecheck:hunkdiff
bun run typecheck:dummy-model
```

### 5. Targeted test workflow


```bash
cd packages/pam
bun test test/flow.test.ts
```


- Prefer targeted package tests while iterating.
- Use root scripts only when change crosses package boundaries or before larger handoff.

### 6. Dummy model testing



- What `dummy-model` is.
- Provider/model/API IDs:
  - provider: `dummy`
  - model: `rulebot`
  - API id: `dummy-rule-stream`
- Rule file format.
- Common match predicates.
- Common response actions.
- Multi-turn tool-call rules.
- Fixture location conventions.
- CLI JSON mode example.
- SDK integration pattern.
- Common pitfalls:
  - Missing `callIndex`.
  - Matching user prompt again after tool results.
  - Volatile timestamp assertions.
  - Forgetting `--no-extensions`.

### 7. Testing extensions with dummy model

Example command template:

```bash
PI_DUMMY_RULES=packages/<extension>/test/e2e-rules/<case>.rules.json \
pi --mode json --no-session --no-extensions \
  -e ./packages/dummy-model/index.ts \
  --extension ./packages/<extension>/index.ts \
  --provider dummy --model rulebot \
  "<prompt>"
```

Special case for hunkdiff:

```bash
--extension ./packages/hunkdiff/pi-extension/index.ts
```

### 8. JSON/RPC testing

- When to use.
- How events are parsed.
- Where helper utilities live:
  - `test/pi-jsonl.ts`
  - `test/pi-rpc-process.ts`
  - `test/pi-sdk-session.ts`
  - `test/pi-isolation.ts`
  - `test/helpers.ts`

### 9. Pilotty testing

- Existing scripts:
  - `scripts/dummy-model-pilotty-smoke.sh`
  - `scripts/pi-extensions-pilotty-e2e.sh`
  - `scripts/prompt-workbench-pilotty-e2e.sh`
- When to use.
- Required external tools.
- Log handling.
- Stable assertions.

### 10. Real-model canaries

- Opt-in only.
- Do not run unless explicitly requested or necessary.
- Prompt Workbench Codex structured-output canary.
- PAM real SDK event smoke.

### 11. Generated artifact hygiene

List ignored/unwanted generated paths:

```text
.pi/dummy-model/pilotty-logs/
.pi/pi-extensions-e2e-logs/
.pi/prompt-workbench/debug/
.pi/prompt-workbench/e2e-logs/
.pi/tmp-fixtures/
```

Prefer `LOG_DIR="$(mktemp -d)"` for Pilotty/manual smokes. Check hygiene with:

```bash
bash scripts/check-generated-artifacts.sh
```

### 12. Validation matrix

| Change type | Minimum validation |
|---|---|
| Shared utility | targeted test + `typecheck:shared` |
| Improvement Kit command/tool | package test + `typecheck:improvement-kit` |
| PAM runtime/storage | targeted PAM tests + `typecheck:pam` |
| Prompt Workbench artifact/recipe | targeted tests + `typecheck:prompt-workbench` |
| Hunkdiff tool/schema | hunkdiff tests + `typecheck:hunkdiff` |
| Dummy model | dummy-model tests + `typecheck:dummy-model` |
| Cross-package API | affected packages + maybe `typecheck:src` |

### 13. What to report after testing

- Commands run.
- Pass/fail result.
- Skipped tests and why.
- Missing external tools.
- Generated artifacts created/removed.
