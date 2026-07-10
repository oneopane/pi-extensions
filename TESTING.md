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

`test:local-gate` is the canonical local deterministic gate for this repository. Hosted CI is intentionally not required; use this command before larger handoffs. It runs typecheck, package tests, deterministic Pi CLI/RPC smokes, and generated artifact hygiene without real model credentials.

### 4. Package commands


```bash
bun run test:shared
bun run test:improvement-kit
bun run test:pam
bun run test:prompt-workbench
bun run test:hunkdiff
bun run test:handoff
bun run test:logseq
bun run test:dummy-model
bun run test:fs-axi
bun run test:lsp-axi
bun run test:zigdoc-axi
bun run test:process-axi
bun run test:python-axi
bun run test:web-axi
bun run test:literature-axi
bun run test:workspace-axi
bun run test:session-axi
bun run test:workflows
bun run test:pi-resource-control
# clipboard-axi has typecheck-only validation

# Process-level deterministic smokes that require pi on PATH
bun run test:pi-rpc
bun run test:dummy-model:cli
bun run test:improvement-kit:rpc
```


```bash
bun run typecheck:shared
bun run typecheck:improvement-kit
bun run typecheck:pam
bun run typecheck:prompt-workbench
bun run typecheck:hunkdiff
bun run typecheck:handoff
bun run typecheck:logseq
bun run typecheck:dummy-model
bun run typecheck:fs-axi
bun run typecheck:test:fs-axi
bun run typecheck:lsp-axi
bun run typecheck:test:lsp-axi
bun run typecheck:zigdoc-axi
bun run typecheck:test:zigdoc-axi
bun run typecheck:process-axi
bun run typecheck:test:process-axi
bun run typecheck:python-axi
bun run typecheck:test:python-axi
bun run typecheck:web-axi
bun run typecheck:test:web-axi
bun run typecheck:literature-axi
bun run typecheck:test:literature-axi
bun run typecheck:workspace-axi
bun run typecheck:test:workspace-axi
bun run typecheck:session-axi
bun run typecheck:test:session-axi
bun run typecheck:workflows
bun run typecheck:session-transcript
bun run typecheck:pi-resource-control
bun run typecheck:test:pi-resource-control
bun run typecheck:clipboard-axi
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

### 11. Coverage reporting

Coverage scripts are local reporting helpers. They run Bun tests with `--coverage` so you can inspect which files and lines were exercised; they do not enforce thresholds.

```bash
bun run coverage
bun run coverage:shared
bun run coverage:dummy-model
bun run coverage:hunkdiff
bun run coverage:improvement-kit
bun run coverage:prompt-workbench
```

PAM coverage is intentionally omitted from the aggregate for now because its suite is larger and more integration-heavy; add a dedicated `coverage:pam` only if that report becomes useful.

### 12. Generated artifact hygiene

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

### 13. Validation matrix

| Change type | Minimum validation |
|---|---|
| Shared utility | targeted test + `typecheck:shared` |
| Improvement Kit command/tool | package test + `typecheck:improvement-kit` |
| PAM runtime/storage | targeted PAM tests + `typecheck:pam` |
| Prompt Workbench artifact/recipe | targeted tests + `typecheck:prompt-workbench` |
| Hunkdiff tool/schema | hunkdiff tests + `typecheck:hunkdiff` |
| Handoff command/prompt/session logic | handoff tests + `typecheck:handoff` |
| Logseq filesystem graph tool | logseq tests + `typecheck:logseq` |
| Filesystem AXI tool | fs-axi tests + shared fs-axi test + `typecheck:fs-axi` + `typecheck:shared` |
| LSP AXI tool | lsp-axi tests + shared lsp-axi typecheck + `typecheck:lsp-axi` + `typecheck:shared` |
| Zigdoc AXI tool | zigdoc-axi tests + shared zigdoc-axi typecheck + `typecheck:zigdoc-axi` + `typecheck:shared` |
| Process AXI tool | process-axi tests + shared process-axi test + `typecheck:process-axi` + `typecheck:shared` |
| Python AXI tool | python-axi tests + `typecheck:python-axi` + `typecheck:test:python-axi` + `typecheck:shared` |
| Web AXI tool | web-axi tests + shared web-axi test + `typecheck:web-axi` + `typecheck:shared` |
| Literature AXI tool | literature-axi tests + shared literature-axi typecheck + `typecheck:literature-axi` + `typecheck:shared` |
| Workspace AXI tool | workspace-axi tests + shared workspace-axi test + `typecheck:workspace-axi` + `typecheck:shared` |
| Session AXI tool | session-axi tests + shared session-axi test + `typecheck:session-axi` + `typecheck:shared` |
| Session transcript command | `typecheck:session-transcript` |
| Dummy model | dummy-model tests + `typecheck:dummy-model` |
| Cross-package API | affected packages + maybe `typecheck:src` |

### 14. What to report after testing

- Commands run.
- Pass/fail result.
- Skipped tests and why.
- Missing external tools.
- Generated artifacts created/removed.
