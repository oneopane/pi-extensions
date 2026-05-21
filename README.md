# Oneopane Pi Extensions

Personal Pi extension workspace and local Pi package for:

- `@oneopane/improvement-kit`
- `@oneopane/persistent-agent-mesh`
- `@oneopane/prompt-workbench`
- `@oneopane/hunkdiff`
- `@oneopane/shared`

The root `package.json` is the Pi package manifest. It loads only user-facing extension entrypoints:

- `./packages/improvement-kit/index.ts`
- `./packages/pam/index.ts`
- `./packages/prompt-workbench/index.ts`
- `./packages/hunkdiff/pi-extension/index.ts`

`packages/shared` is a headless shared package and is not listed as a Pi extension. `packages/dummy-model` is test-only and must be loaded explicitly in deterministic E2E tests.

## Local development install

Install this repo as a local Pi package during development:

```bash
pi install /Users/oneopane/Documents/code/pi-extensions
```

Use `/reload` in Pi after edits.

## Testing

Run the default source + test checks:

```bash
bun run typecheck
bun run test
```

Run the local deterministic gate:

```bash
bun run test:local-gate
```

The local gate is the canonical repository gate; hosted CI is intentionally not required. It runs typecheck, package tests, deterministic Pi CLI/RPC smokes, and generated artifact hygiene. It does not use real model credentials.

The default test matrix covers:

- `packages/shared` unit tests and the Pi package-load smoke test
- `packages/prompt-workbench` unit tests
- `packages/improvement-kit` unit tests
- `packages/pam` unit tests
- `packages/hunkdiff` unit and deterministic dummy-model E2E tests
- `packages/dummy-model` unit tests

Package-scoped commands are also available:

```bash
bun run test:shared
bun run test:prompt-workbench
bun run test:improvement-kit
bun run test:pam
bun run test:hunkdiff
bun run test:dummy-model
```

Deterministic integration smoke tests:

```bash
# Spawn Pi RPC and verify extension command discovery.
bun run test:pi-rpc

# Exercise dummy/rulebot through real Pi JSON/RPC, including abort behavior.
bun run test:dummy-model:cli

# Spawn Pi RPC with Improvement Kit and verify /fb and /form discovery.
bun run test:improvement-kit:rpc
```

Optional local Pilotty smokes:

```bash
LOG_DIR="$(mktemp -d)" bash scripts/dummy-model-pilotty-smoke.sh
LOG_DIR="$(mktemp -d)" bash scripts/pi-extensions-pilotty-e2e.sh
```

Coverage reports are available locally without thresholds:

```bash
bun run coverage
bun run coverage:shared
bun run coverage:dummy-model
bun run coverage:hunkdiff
bun run coverage:improvement-kit
bun run coverage:prompt-workbench
```

Real-model canaries are opt-in only and should not be part of the default gate.

## Git install

After this repo is pushed to GitHub, install it on another machine with:

```bash
pi install git:github.com/oneopane/pi-extensions
```

Or install a pinned version/tag:

```bash
pi install git:github.com/oneopane/pi-extensions@<tag>
```
