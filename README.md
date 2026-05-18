# Oneopane Pi Extensions

Personal Pi extension workspace.

This repository currently contains copied source from the existing local Pi extension directories:

- `packages/pam` from `~/.pi/agent/extensions/pam`
- `packages/prompt-workbench` from `~/.pi/agent/extensions/prompt-workbench`
- `packages/improvement-kit` from `~/.pi/agent/extensions/improvement-kit`
- `packages/shared` as the new empty shared package for future extraction

No code migration/refactor has been performed yet. Existing extension entrypoints are preserved inside their copied packages. Dependency folders and obvious generated session/audit artifacts were not copied into the repository.

## Development install

Install this repo as a local Pi package during development:

```bash
pi install /Users/oneopane/Documents/code/pi-extensions
```

The root `package.json` Pi manifest loads:

- `./packages/improvement-kit/index.ts`
- `./packages/pam/index.ts`
- `./packages/prompt-workbench/index.ts`

Use `/reload` in Pi after edits.
