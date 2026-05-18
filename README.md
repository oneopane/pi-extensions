# Oneopane Pi Extensions

Personal Pi extension workspace and local Pi package for:

- `@oneopane/improvement-kit`
- `@oneopane/persistent-agent-mesh`
- `@oneopane/prompt-workbench`
- `@oneopane/shared`

The root `package.json` is the Pi package manifest. It loads only extension entrypoints:

- `./packages/improvement-kit/index.ts`
- `./packages/pam/index.ts`
- `./packages/prompt-workbench/index.ts`

`packages/shared` is a headless shared package and is not listed as a Pi extension.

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

The default test matrix covers:

- `packages/shared` unit tests and the Pi package-load smoke test
- `packages/prompt-workbench` unit tests
- `packages/improvement-kit` unit tests
- `packages/pam` unit tests

Package-scoped commands are also available:

```bash
bun run test:shared
bun run test:prompt-workbench
bun run test:improvement-kit
bun run test:pam
```

Optional integration smoke tests:

```bash
# Spawn Pi RPC and verify extension command discovery.
bun run test:pi-rpc

# Exercise PAM's real SDK event path. This is intentionally opt-in.
PAM_REAL_SDK_EVENT_SMOKE=1 bun run --cwd packages/pam smoke:real-sdk-events
```

## Git install

After this repo is pushed to GitHub, install it on another machine with:

```bash
pi install git:github.com/oneopane/pi-extensions
```

Or install a pinned version/tag:

```bash
pi install git:github.com/oneopane/pi-extensions@<tag>
```
