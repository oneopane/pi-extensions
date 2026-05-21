# Evidence

Date: 2026-05-20  
Repository root: `/Users/oneopane/Documents/code/pi-extensions`

## Required files read

| Path | Evidence extracted |
| --- | --- |
| `.pi/skills/pi-extensions-testing/SKILL.md` | Canonical test selection policy; dummy-model explicit-load guidance; Pilotty/canary/generated artifact policy. |
| `package.json` | Root scripts; workspaces; root `pi.extensions` includes Improvement Kit, PAM, Prompt Workbench, Hunkdiff; dummy-model absent. |
| `README.md` | Current testing docs are stale: omit Hunkdiff/dummy-model from root testing docs and omit Hunkdiff from extension list. |
| `.gitignore` | Generated `.pi/...` paths are listed, but status still has added generated files. |
| `docs/plans/dummy-model-extension-e2e-harness/README.md` | Existing narrower RFC recommends dummy-model as default deterministic model for extension E2E. |
| `docs/plans/dummy-model-extension-e2e-harness/04-implementation-plan.md` | Existing atomic helper/fixture/Pilotty/canary plan reused by this broader RFC. |
| `docs/plans/dummy-model-extension-e2e-harness/05-testing-rollout-and-risks.md` | Existing deterministic E2E rollout/canary risk model referenced. |
| `scripts/dummy-model-pilotty-smoke.sh` | Deterministic dummy Pilotty smoke shape, log dirs, stable string assertion. |
| `scripts/pi-extensions-pilotty-e2e.sh` | Broad Pilotty suite, default logs, optional `RUN_MODEL_TESTS`, tracked-only mutation check. |
| `scripts/prompt-workbench-pilotty-e2e.sh` | Real Codex canary with debug JSONL, export, recipe doctor, unsupported model assertions. |
| `packages/dummy-model/README.md` | Provider/model/API IDs, rule format, JSON/RPC examples, SDK pattern, explicit-load contract. |
| `packages/dummy-model/test/cli-smoke.test.ts` | Opt-in CLI smoke gated by `PI_DUMMY_MODEL_CLI_SMOKE=1`; local JSONL/RPC process helpers. |
| `packages/dummy-model/test/sdk-integration.test.ts` | `DefaultResourceLoader` + `createAgentSession` dummy session pattern; `read` tool-call loop. |
| `packages/shared/test/pi-rpc-smoke.test.ts` | Opt-in RPC command discovery smoke gated by `PI_RPC_EXTENSION_SMOKE=1`. |
| `packages/shared/test/pi-package-load.test.ts` | Root package load contract, exact extension paths. |
| `packages/hunkdiff/pi-extension/README.md` | Hunk daemon dependency and launcher resolution. |
| `packages/hunkdiff/pi-extension/index.ts` | Tool registration names and prompt guidelines for `hunk_session_*`. |
| `packages/hunkdiff/pi-extension/schemas.ts` | Arg builders, selector validation, target validation, stdin apply command. |
| `packages/pam/tsconfig.test.json` | PAM test typecheck includes source/tests/root helper with relaxed strictness but still fails. |
| `packages/pam/test/store.test.ts` | Typecheck hotspot with private backend access and stale run/task/event shapes. |
| `packages/pam/docs/pam_rlm_ralph_test_quarantine.md` | Quarantine classification policy; no current quarantined tests. |
| `packages/prompt-workbench/docs/manual-validation.md` | Manual validation checklist; structured-output checks requiring real Codex canary. |
| `test/helpers.ts` | Existing `withEnv` and `fakePi` helper patterns. |

Optional/reference files also read: `packages/prompt-workbench/README.md`, `packages/shared/README.md`, `packages/pam/docs/compact-llm-api.md`, and part of `packages/pam/docs/plans/pam-pi-subagents-upgrade/validation_1.md` to ground package-specific opportunities.

## Preflight commands

### Root and docs directory

Command:

```bash
pwd
git rev-parse --show-toplevel 2>/dev/null || jj root 2>/dev/null
[ -d docs/plans ] && echo 'docs/plans exists' || echo 'docs/plans missing'
if [ -d docs/plans/pi-extensions-testing-improvements ]; then echo 'target exists'; else echo 'target missing'; fi
[ -d .github ] && find .github -maxdepth 3 -type f | sort || echo '.github missing'
[ -f bunfig.toml ] && echo 'bunfig.toml exists' || echo 'bunfig.toml missing'
```

Output summary:

```text
/Users/oneopane/Documents/code/pi-extensions
/Users/oneopane/Documents/code/pi-extensions
docs/plans exists
target missing
.github missing
bunfig.toml missing
```

Decision: create `docs/plans/pi-extensions-testing-improvements/`.

### Tool availability and package counts

Command:

```bash
command -v bun
command -v pi
command -v pilotty
command -v jq
for pkg in dummy-model hunkdiff improvement-kit pam prompt-workbench shared; do
  find "packages/$pkg/test" -type f -name '*.test.ts' | wc -l
  find "packages/$pkg" -type f -name '*.ts' ! -path '*/test/*' ! -path '*/node_modules/*' | wc -l
done
```

Output summary:

```text
bun: /opt/homebrew/bin/bun
pi: /opt/homebrew/bin/pi
pilotty: /opt/homebrew/bin/pilotty
jq: /usr/bin/jq

test file counts:
dummy-model 5
hunkdiff 4
improvement-kit 26
pam 79
prompt-workbench 17
shared 16

non-test TypeScript counts:
dummy-model 7
hunkdiff 4
improvement-kit 13
pam 190
prompt-workbench 36
shared 84
```

## Script and manifest evidence

### Root scripts and Pi extensions

Command:

```bash
bun -e 'const p=await Bun.file("package.json").json(); console.log(Object.keys(p.scripts).sort().join("\n"))'
bun -e 'const p=await Bun.file("package.json").json(); console.log((p.pi.extensions||[]).join("\n"))'
```

Important output:

```text
test
test:dummy-model
test:dummy-model:cli
test:hunkdiff
test:improvement-kit
test:pam
test:pi-rpc
test:prompt-workbench
test:shared
typecheck
typecheck:dummy-model
typecheck:hunkdiff
typecheck:improvement-kit
typecheck:pam
typecheck:prompt-workbench
typecheck:shared
typecheck:src
typecheck:test
typecheck:test:hunkdiff
typecheck:test:improvement-kit
typecheck:test:pam
typecheck:test:prompt-workbench
typecheck:test:shared

./packages/improvement-kit/index.ts
./packages/pam/index.ts
./packages/prompt-workbench/index.ts
./packages/hunkdiff/pi-extension/index.ts
```

Confidence: high.

### Coverage scripts absent

Command:

```bash
rg -n "coverage|test:coverage" package.json packages/*/package.json || true
```

Output:

```text
(no output)
```

Conclusion: no coverage script is currently defined.

## Typecheck evidence

### Source typecheck

Command:

```bash
bun run typecheck:src
```

Output summary:

```text
tsc -p packages/improvement-kit/tsconfig.json
tsc -p packages/pam/tsconfig.json
tsc -p packages/prompt-workbench/tsconfig.json
tsc -p packages/shared/tsconfig.json
tsc -p packages/hunkdiff/tsconfig.json
tsc -p packages/dummy-model/tsconfig.json
```

Result: passed.

### Non-PAM test typechecks

Command:

```bash
for script in typecheck:test:shared typecheck:test:prompt-workbench typecheck:test:improvement-kit typecheck:test:hunkdiff; do
  bun run "$script"
done
```

Result summary:

```text
typecheck:test:shared PASS
typecheck:test:prompt-workbench PASS
typecheck:test:improvement-kit PASS
typecheck:test:hunkdiff PASS
```

### PAM test typecheck failure

Command:

```bash
bun run typecheck:test:pam
```

Important output:

```text
packages/pam/test/store.test.ts(332,49): error TS2341: Property 'backend' is private and only accessible within class 'MeshStore'.
packages/pam/test/store.test.ts(346,35): error TS2345: Argument of type '{ eventId: string; eventType: string; generatedAt: string; ... }' is not assignable to parameter of type 'MeshEvent'.
  Type ... is missing the following properties from type 'MeshEvent': artifactType, actor, causality, artifactLinks, and 7 more.
packages/pam/test/store.test.ts(374,24): error TS2341: Property 'backend' is private and only accessible within class 'MeshStore'.
packages/pam/test/store.test.ts(394,24): error TS2341: Property 'backend' is private and only accessible within class 'MeshStore'.
packages/pam/test/store.test.ts(403,24): error TS2341: Property 'backend' is private and only accessible within class 'MeshStore'.
packages/pam/test/store.test.ts(421,22): error TS2341: Property 'backend' is private and only accessible within class 'MeshStore'.
packages/pam/test/store.test.ts(504,20): error TS2304: Cannot find name 'MeshRun'.
packages/pam/test/store.test.ts(537,67): error TS2353: Object literal may only specify known properties, and 'context' does not exist in type 'MeshRun'.
packages/pam/test/store.test.ts(543,67): error TS2353: Object literal may only specify known properties, and 'context' does not exist in type 'MeshRun'.
packages/pam/test/store.test.ts(549,67): error TS2353: Object literal may only specify known properties, and 'context' does not exist in type 'MeshRun'.
packages/pam/test/store.test.ts(579,73): error TS2353: Object literal may only specify known properties, and 'context' does not exist in type 'MeshRun'.
packages/pam/test/store.test.ts(584,73): error TS2353: Object literal may only specify known properties, and 'context' does not exist in type 'MeshRun'.
packages/pam/test/store.test.ts(607,16): error TS2304: Cannot find name 'MeshRun'.
packages/pam/test/store.test.ts(624,18): error TS2304: Cannot find name 'MeshEvent'.
packages/pam/test/store.test.ts(666,9): error TS2353: Object literal may only specify known properties, and 'context' does not exist in type 'MeshRun'.
packages/pam/test/store.test.ts(673,9): error TS2322: Type '"pending"' is not assignable to type '"running" | "succeeded" | "failed" | "blocked" | "cancelled" | "queued"'.
packages/pam/test/store.test.ts(693,7): error TS2322: Type 'number' is not assignable to type 'string'.
packages/pam/test/store.test.ts(747,9): error TS2353: Object literal may only specify known properties, and 'context' does not exist in type 'MeshRun'.
packages/pam/test/store.test.ts(792,9): error TS2353: Object literal may only specify known properties, and 'context' does not exist in type 'MeshRun'.
```

Result: failed with exit code 2.

Confidence: high.

## Test run evidence

### Passing non-PAM/package/opt-in smokes

Command:

```bash
for script in test:shared test:prompt-workbench test:improvement-kit test:hunkdiff test:dummy-model test:dummy-model:cli test:pi-rpc; do
  bun run "$script"
done
```

Output summary:

```text
test:shared PASS — 106 pass / 1 skip
test:prompt-workbench PASS — 84 pass
test:improvement-kit PASS — 84 pass
test:hunkdiff PASS — 12 pass
test:dummy-model PASS — 11 pass / 2 skip
test:dummy-model:cli PASS — 2 pass
test:pi-rpc PASS — 1 pass
```

Confidence: high.

### PAM test failure

Command:

```bash
bun run test:pam
```

Output summary:

```text
251 pass
80 fail
1816 expect() calls
Ran 331 tests across 79 files.
```

Representative failures:

```text
error: No typed agent definition is registered for handoff-only-agent
  at definitionFor packages/pam/src/core/runtime/manifest.ts:22
  at createInvocationManifest packages/pam/src/core/runtime/manifest.ts:94
```

```text
error: Unknown ProgramRun: pr-top
  at projectProgramRunObject packages/pam/src/services/projections.ts:924
```

```text
Expected to contain: "run-failed:run-failed"
Received: []
  in packages/pam/test/attention.test.ts
```

```text
Expected: true
Received: false
  in packages/pam/test/projections.test.ts search/relation expectations
```

```text
Expected: > 0
Received: 0
  in packages/pam/test/attention.test.ts attentionProjectionService
```

Conclusion: root `bun run test` is currently blocked by PAM.

Confidence: high.

## Generated artifact evidence

Command:

```bash
for path in .pi/pi-extensions-e2e-logs .pi/dummy-model/pilotty-logs .pi/prompt-workbench/debug .pi/prompt-workbench/e2e-logs .pi/tmp-fixtures; do
  find "$path" -type f | wc -l
done

git check-ignore --no-index -v \
  .pi/pi-extensions-e2e-logs/20260520T191325Z/results.jsonl \
  .pi/tmp-fixtures/input.json || true

(jj status 2>/dev/null || git status --short) | grep -E '^A \.pi/(pi-extensions-e2e-logs|tmp-fixtures)' | wc -l
```

Output summary:

```text
.pi/pi-extensions-e2e-logs 588
.pi/dummy-model/pilotty-logs 4
.pi/prompt-workbench/debug 3
.pi/prompt-workbench/e2e-logs missing
.pi/tmp-fixtures 2

.gitignore:22:.pi/pi-extensions-e2e-logs/  .pi/pi-extensions-e2e-logs/20260520T191325Z/results.jsonl
.gitignore:25:.pi/tmp-fixtures/              .pi/tmp-fixtures/input.json

574 added generated status entries for .pi/pi-extensions-e2e-logs or .pi/tmp-fixtures
```

Conclusion: ignore patterns exist, but generated files are already added/tracked in VCS status. Scripts must detect generated additions, not only rely on `.gitignore`.

Confidence: high.

## Package test inventory command

Command:

```bash
for pkg in dummy-model hunkdiff improvement-kit pam prompt-workbench shared; do
  find "packages/$pkg/test" -maxdepth 2 -type f -name '*.test.ts' | sort
done
```

Relevant output summarized:

- `dummy-model`: `cli-smoke`, `matcher`, `schema`, `sdk-integration`, `stream`.
- `hunkdiff`: `cli`, `format`, `path-normalization`, `schemas`.
- `improvement-kit`: 26 files covering feedback, forms, proposals, storage, domains, tool-box, session search.
- `pam`: 79 files covering durable runtime, projections, flow, daemon, compact API, facade, doctor, store, workflows.
- `prompt-workbench`: 17 files covering recipes, artifact flow, structured output, generation seams, preview/export/product behavior.
- `shared`: 16 files covering forms, prompt primitives/materializer/recipes/artifacts, structured output, package load, RPC smoke, session index.

## File and symbol references

| Reference | Evidence |
| --- | --- |
| `package.json` `pi.extensions` | Root manifest loads Improvement Kit, PAM, Prompt Workbench, Hunkdiff; dummy-model absent. |
| `packages/dummy-model/README.md` | `dummy/rulebot`, API `dummy-rule-stream`, explicit load, `PI_DUMMY_RULES`, JSON/RPC/SDK examples. |
| `packages/dummy-model/test/sdk-integration.test.ts` `createDummySession` | Existing SDK pattern with `DefaultResourceLoader`, `ModelRegistry`, `SessionManager.inMemory`, `SettingsManager.inMemory`. |
| `packages/dummy-model/test/cli-smoke.test.ts` `waitForRpcAgentEnd` | Existing JSONL/RPC child process pattern to extract into shared helpers. |
| `packages/shared/test/pi-rpc-smoke.test.ts` `waitForResponse` | Existing RPC process helper duplication. |
| `packages/shared/test/pi-package-load.test.ts` | Executable root manifest contract. |
| `packages/hunkdiff/pi-extension/index.ts` | Registers `hunk_session_list`, `hunk_session_get`, `hunk_session_context`, `hunk_session_review`, `hunk_session_navigate`, `hunk_session_reload`, comment tools. |
| `packages/hunkdiff/pi-extension/schemas.ts` | `buildListArgs`, `buildNavigateArgs`, `buildReloadArgs`, `buildCommentApplyCommand`, etc. |
| `packages/pam/src/core/runtime/manifest.ts` `definitionFor` | Runtime failure source for missing typed agent definitions in PAM tests. |
| `packages/pam/src/services/projections.ts` `projectProgramRunObject` | Runtime failure source for missing `ProgramRun` projections. |
| `packages/pam/docs/pam_rlm_ralph_test_quarantine.md` | Policy for classifying/quarantining tests. |
| `packages/prompt-workbench/docs/manual-validation.md` | Manual/canary behaviors, especially Codex structured output. |
| `scripts/pi-extensions-pilotty-e2e.sh` | Broad Pilotty suite, `RUN_MODEL_TESTS`, `git diff --name-only` mutation check. |
| `scripts/prompt-workbench-pilotty-e2e.sh` | Real Codex canary and debug JSONL assertions. |

## Confidence table

| Claim | Confidence | Basis |
| --- | --- | --- |
| Repo root is `/Users/oneopane/Documents/code/pi-extensions`. | High | `pwd` and VCS root command. |
| Root default gates are blocked by PAM. | High | `typecheck:test:pam` and `test:pam` failures. |
| Non-PAM package tests currently pass. | High | Commands rerun in this session. |
| Dummy-model is explicit-load only. | High | `package.json` and dummy-model README. |
| Hunkdiff is in root manifest but root README omits it. | High | `package.json`, README, package-load test. |
| Generated `.pi/**` artifacts are present as added status entries. | High | VCS status and generated count commands. |
| CI workflows are absent. | High | `.github missing`. |
| Coverage scripts are absent. | High | `rg coverage` found no package/root scripts. |
| PAM failures are mostly fixture/contract drift. | Medium-high | Failure clusters show stale typed/durable assumptions; source typecheck passes. |
| Hunkdiff lacks deterministic dummy-model tool-call E2E. | Medium-high | Test inventory covers schemas/format/path/CLI but no dummy-model E2E. |

## Worktree note

The working copy contained extensive unrelated/generated changes before this RFC was written. This RFC session only wrote documentation files under `docs/plans/pi-extensions-testing-improvements/`.
