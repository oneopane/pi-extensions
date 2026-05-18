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

## Git install

After this repo is pushed to GitHub, install it on another machine with:

```bash
pi install git:github.com/oneopane/pi-extensions
```

Or install a pinned version/tag:

```bash
pi install git:github.com/oneopane/pi-extensions@<tag>
```
