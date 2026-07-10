# AGENTS.md

> Purpose: the file every coding agent should read first when working anywhere in this repo.


### 1. Repository purpose

- This is a Bun/TypeScript monorepo for Pi extensions and support packages.
- Root `package.json` is also the Pi package manifest.
- Loaded Pi extensions:
  - `packages/improvement-kit/index.ts`
  - `packages/pam/index.ts`
  - `packages/prompt-workbench/index.ts`
  - `packages/hunkdiff/pi-extension/index.ts`
  - `packages/handoff/index.ts`
  - `packages/logseq/index.ts`
  - `packages/obsidian-axi/index.ts`
  - `packages/jujutsu-axi/index.ts`
  - `packages/fs-axi/index.ts`
  - `packages/lsp-axi/index.ts`
  - `packages/zigdoc-axi/index.ts`
  - `packages/process-axi/index.ts`
  - `packages/python-axi/index.ts`
  - `packages/web-axi/index.ts`
  - `packages/literature-axi/index.ts`
  - `packages/workspace-axi/index.ts`
  - `packages/session-axi/index.ts`
  - `packages/session-transcript/index.ts`
  - `packages/workflows/extensions/workflow.ts`
  - `packages/clipboard-axi/index.ts`
  - `packages/pi-resource-control/index.ts`
- Non-loaded support packages:
  - `packages/shared`
  - `packages/dummy-model`

### 2. Read order for agents


```md
Before editing:
1. Read this file.
2. Read `TESTING.md` if changing tests or test infrastructure.
3. Read the nearest package `AGENTS.md`.
4. Read package README/docs relevant to the change.
```

### 3. Package map


| Package | Role | Read next |
|---|---|---|
| `shared` | Headless cross-extension utilities | `packages/shared/AGENTS.md` |
| `improvement-kit` | Feedback, forms, proposals, generic toolbox rendering | `packages/improvement-kit/AGENTS.md` |
| `pam` | Durable typed agent runtime/orchestration | `packages/pam/AGENTS.md` |
| `prompt-workbench` | Prompt preparation and artifact generation | `packages/prompt-workbench/AGENTS.md` |
| `hunkdiff` | Hunk live-review Pi integration | `packages/hunkdiff/AGENTS.md` |
| `handoff` | Variant-aware handoff prompt/session extension | `packages/handoff/AGENTS.md` |
| `dummy-model` | Deterministic provider/model test harness | `packages/dummy-model/AGENTS.md` |
| `fs-axi` | Safe bounded filesystem search, inventory, inspect, and dry-run mutation tools | `packages/fs-axi/AGENTS.md` |
| `lsp-axi` | Safe bounded read-only Language Server Protocol semantic inspection tools | `packages/lsp-axi/AGENTS.md` |
| `zigdoc-axi` | Safe bounded read-only Zig documentation lookup tools | `packages/zigdoc-axi/AGENTS.md` |
| `process-axi` | Safe local process checks and managed detached jobs | `packages/process-axi/AGENTS.md` |
| `python-axi` | Ergonomic uv-backed one-off Python execution and failure recovery | `packages/python-axi/AGENTS.md` |
| `web-axi` | Safe bounded public web read/search/crawl AXI tools | `packages/web-axi/AGENTS.md` |
| `literature-axi` | Safe scholarly search, paper lookup, arXiv HTML reading, and source download AXI tools | `packages/literature-axi/AGENTS.md` |
| `workspace-axi` | Safe workspace detection, check recipes, and package plans | `packages/workspace-axi/AGENTS.md` |
| `session-axi` | Safe Pi session discovery, reading, and usage reports | `packages/session-axi/AGENTS.md` |
| `session-transcript` | Session transcript export command | package has no local AGENTS.md |
| `jujutsu-axi` | Session-aware non-interactive Jujutsu workflows | `packages/jujutsu-axi/AGENTS.md` |
| `workflows` | Dynamic workflow orchestration tool/runtime | `packages/workflows/AGENTS.md` |
| `clipboard-axi` | Write-only local clipboard tool | `packages/clipboard-axi/AGENTS.md` |
| `pi-resource-control` | In-Pi resource/settings toggles and reload command | `packages/pi-resource-control/AGENTS.md` |

### 4. Architectural boundaries


#### `shared` stays headless

- No command/tool registration.
- No dependency on extension packages.
- Use for reusable primitives only.

#### Improvement Kit stays generic

- Feedback/forms/proposals/toolbox rendering.
- No PAM-specific orchestration.
- `feedback_record` records only; no file mutation or proposal approval.

#### PAM owns durable orchestration

- Agents, flows, policies, runs, manifests, durable logs.
- Do not move generic feedback/forms/toolbox concerns into PAM.

#### Prompt Workbench prepares only

- Does not submit prompts.
- Does not invoke downstream tools.
- Does not invoke PAM.
- Target profiles are inert metadata.

#### Hunkdiff controls live Hunk sessions only

- Use session tools.
- Do not launch interactive Hunk from agents.

#### Handoff owns session-transfer ergonomics

- Generate variant-aware handoff prompts and start fresh linked sessions.
- Do not implement downstream tasks from the handoff command itself.
- Keep Prompt Workbench prompt-preparation and PAM orchestration boundaries intact.

#### Dummy model is test-only/support

- Do not auto-load from root.
- Prefer it over real models for E2E tests.

### 5. Standard development commands

```bash
bun run typecheck
bun run test
```

Package-specific scripts are listed in `TESTING.md`.

### 6. Testing quick policy


- Prefer narrow deterministic tests.
- Use dummy model over real models.
- Run package-local tests while iterating.
- Read `TESTING.md` before adding/changing tests.
- Report what was run.

### 7. Generated artifacts and hygiene

- Avoid committing `.pi` logs/debug output.
- Common generated paths.
- Check `jj status` or `git status --short`.

### 8. Version control expectations

- Do not commit unless asked.
- Do not overwrite unrelated user changes.
- Prefer non-interactive commands.
- Repo may be using `jj`.

### 9. Final response expectations

- Summarize changed files.
- List validation commands.
- Mention skipped tests.
- Mention known risks.
