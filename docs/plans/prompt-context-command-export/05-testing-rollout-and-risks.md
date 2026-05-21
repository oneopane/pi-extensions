# 05 — Testing, rollout, migration, observability, rollback, and risks

## Testing strategy

Follow `TESTING.md`: cheapest deterministic proof first, package-local tests while iterating, no real LLMs by default.

### Unit tests

Primary target: `packages/prompt-workbench/test/`.

Recommended tests:

| Area | Test focus |
|---|---|
| Export types/validation | Valid/invalid `prompt.contextCommandExport.v1` specs; shared source validation delegation. |
| Source adaptation | Workbench manual/session sources to shared inputs; privacy default behavior; file-slice dynamic source preservation. |
| Shared bundle integration | Fake `readTextFile` services; exact rebuilt content; omitted/truncated source records. |
| Markdown artifact rendering | Frontmatter, prepared prompt section, evidence marker, manifest/provenance, no raw capture by default. |
| Static command rendering | Pi frontmatter, `argument-hint`, `$ARGUMENTS` block, safe evidence boundaries. |
| Path/collision logic | Slug sanitization, default paths, overwrite failure, suffix behavior, command collision diagnostics. |
| Dynamic spec loader | Search order, JSON parse diagnostics, validation diagnostics, override precedence, provenance. |
| Dynamic command map | Reserved commands, duplicate commands, `prompt:` namespace, recipe-command coexistence. |
| Dynamic runner | Rebuilds from current fake files, reports changed/missing sources, never calls `sendUserMessage`. |
| `/prompt:export` integration | Existing JSON behavior preserved; new formats write expected outputs; inert status messages. |

### Existing tests likely to update

- `packages/prompt-workbench/test/extension-registration.test.ts` if dynamic specs can register commands during startup.
- `packages/prompt-workbench/test/wave3-product.test.ts` for new export product surfaces.
- `packages/prompt-workbench/test/context-bundle.test.ts` only if local context behavior changes; avoid broad migration in v1.

### Shared tests

Run shared tests only if implementation changes shared. Otherwise, Prompt Workbench tests and typecheck should catch cross-package import usage.

If shared changes are needed, validate with:

- `bun run test:shared`
- `bun run typecheck:shared`

### Integration/E2E tests

Default implementation should not require real models. If command registration or non-UI JSON-mode behavior needs E2E coverage, use the dummy model guidance from `TESTING.md`:

- provider: `dummy`
- model: `rulebot`
- extension under test: `./packages/prompt-workbench/index.ts`

Only add JSON/RPC/Pilotty tests if unit/fake Pi coverage cannot prove behavior.

### Manual validation scenarios

1. Generate a Prompt Workbench artifact.
2. Run static Markdown export to a temp output path.
3. Confirm file contains prepared prompt and untrusted context evidence.
4. Run static command export to a temp `commands/` fixture.
5. Confirm generated frontmatter matches Pi prompt-template docs.
6. Run dynamic spec export with a file-slice source.
7. Reload Prompt Workbench in an isolated environment.
8. Confirm generated `/prompt:<slug>` command appears.
9. Change the referenced file.
10. Run the generated command and verify rebuilt context reflects current file content and provenance notes changed/fresh status.
11. Confirm generated command previews/inserts/copies only and does not auto-submit.

## Minimum validation matrix by change type

| Change type | Minimum validation |
|---|---|
| Prompt Workbench pure renderer/path/schema | targeted Bun test + `bun run typecheck:prompt-workbench` |
| Prompt Workbench command registration | targeted registration tests + `bun run test:prompt-workbench` |
| Dynamic loader/search paths | loader tests with temp dirs + `typecheck:prompt-workbench` |
| Cross-package shared context usage | affected Prompt Workbench tests + `typecheck:prompt-workbench`; shared tests only if shared changes |
| Any shared API change | `bun run test:shared` + `bun run typecheck:shared` + affected Prompt Workbench tests |
| CLI/RPC smoke | dummy model only; no real provider by default |

## Rollout plan

### Stage 1 — Static artifact export

Ship `prompt-markdown` export first.

Why:

- Lowest runtime risk.
- No new command discovery or reload behavior.
- Immediately satisfies durable Markdown artifact need.

### Stage 2 — Static prompt-template command export

Ship `pi-command-markdown` export after Markdown artifacts.

Why:

- Reuses Stage 1 rendering and path safety.
- Root `package.json` already loads `commands/`.
- Provides direct slash-command ergonomics.

### Stage 3 — Dynamic spec loader and doctor

Ship loader/diagnostics before generated commands.

Why:

- Users and tests can inspect spec validity without command side effects.
- Mirrors Prompt Workbench recipe rollout patterns.

### Stage 4 — Dynamic generated commands

Register generated Prompt Workbench commands from valid specs.

Why:

- Adds dynamic behavior only after loader/diagnostics are reliable.
- Keeps commands in `prompt:` namespace by default.

### Stage 5 — Dynamic export creation

Allow `/prompt:export --mode dynamic` to produce specs after runtime can load/run them.

Why:

- Prevents writing specs users cannot use.
- Ensures validation round-trip exists.

## Migration strategy

### Existing shared context API

No migration expected. Use existing API.

### Existing Prompt Workbench local context bundle

Do not replace `prompt-workbench.contextBundle.v1` in v1. Treat it as a compatibility source for current generation flows.

New export logic should:

- convert relevant Workbench source data to shared `PromptContextSourceInput` when exporting,
- include old local bundle hashes/manifests as provenance if useful,
- avoid storing new durable exports in the old local bundle schema.

A later migration may switch Prompt Workbench generation context to shared context bundles directly. That should be a separate plan because it touches model-generation prompts and existing tests.

### Existing `/prompt:export` users

Preserve defaults:

- no args still behaves as existing artifact JSON export or current documented default,
- existing `--format artifact-json` works,
- existing `--format handoff-envelope-json` works,
- existing `--include-raw-capture` and `--include-context-excerpts` semantics remain unchanged for JSON exports.

### Generated files

Static and dynamic exports are new files. No repository migration is required.

## Observability and diagnostics

### Export diagnostics

Every export should produce structured diagnostics with:

- export format/mode,
- output path(s),
- command name if applicable,
- privacy mode,
- source count,
- omitted source count,
- truncation count,
- rendered byte count,
- context output hash,
- collision/overwrite decisions.

### User-facing reporting

Interactive mode:

- Notify successful paths.
- Warn about omitted/truncated sources.
- Warn when `/reload` is needed.
- Confirm sensitive/session context inclusion.

Non-UI mode:

- Use `pi.sendMessage()` with `customType` such as `prompt-workbench:export` and `triggerTurn: false`.
- Include structured details for automation.

### Doctor output

Dynamic command specs should have doctor output similar to `/prompt:recipes doctor`:

- search directories,
- loaded specs,
- active vs overridden specs,
- diagnostics,
- generated command map,
- command collisions,
- privacy/source summaries.

## Rollback plan

### Static exports

Rollback is simple:

- Remove generated `docs/prompts/<slug>.md` or `commands/<slug>.md` files.
- No session or source migration is needed.

### Dynamic specs

Rollback options:

- Delete or rename `*.context-command.json` spec files.
- Remove their search path from the environment/config.
- Run `/reload` so generated commands disappear.

### Code rollback

Because shared is not modified by default, rollback should be localized to Prompt Workbench modules and tests. Existing JSON export behavior should be guarded by tests to detect regressions.

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Shared accidentally gains Pi runtime side effects | Violates package boundary; harder reuse | Keep all command/export orchestration in Prompt Workbench; shared tests/import audits. |
| Prompt Workbench accidentally submits generated prompts | Violates strict preparation boundary | Tests assert no `sendUserMessage`; code review around generated command runner. |
| Static command exports include sensitive session context | Privacy leak into committed `commands/` | Default exclude session/sensitive sources; require explicit opt-in and frontmatter privacy flags. |
| Dynamic commands collide with existing commands | Unexpected command shadowing | Use `prompt:` namespace by default; `pi.getCommands()` checks; command-map diagnostics. |
| Plain prompt templates cannot rebuild context | User confusion | Clearly label static vs dynamic modes; dynamic specs use extension commands. |
| Dynamic specs become executable configuration | Security concern | Keep specs data-only; no callbacks or arbitrary code; validate all fields. |
| File paths escape project root | Privacy/security risk | Use shared `normalizeAllowedPath()` behavior through build options/root and Prompt Workbench path checks. |
| Generated files overwrite user work | Data loss | Fail on existing files by default; require `--overwrite` or suffix. |
| Context gets stale | Incorrect evidence | Store expected hashes; shared provenance reports changed/missing/fresh status. |
| Markdown/YAML frontmatter escaping bugs | Invalid command files | Renderer tests with quotes, colons, multiline descriptions. |
| Existing `/prompt:export` behavior regresses | User breakage | Preserve existing tests and add compatibility cases. |

## Open risks requiring product decision

1. Should dynamic command specs be private `.pi` files by default or public `docs/prompts`/`commands` files by default?
2. Should dynamic generated commands be `/prompt:<slug>` only in v1, or allow direct `/slug`?
3. Should dynamic commands preview/insert only, or offer an explicit “send now” action later? The current recommendation is no auto-send for v1.
4. Should static command export include context snapshots by default, or default to prompt-only unless `--include-context` is passed?

## Acceptance criteria

A completed implementation must satisfy:

- Static Markdown artifact export exists and is documented.
- Static Pi prompt-template export exists and is documented.
- Dynamic context command specs load with diagnostics.
- Dynamic generated commands rebuild shared context from current files.
- Shared remains headless.
- Prompt Workbench does not submit generated prompts.
- Privacy defaults avoid raw/session/sensitive leakage.
- Existing JSON exports continue to work.
- Deterministic tests pass without real LLM credentials.

## Implementation agent checklist

Before coding:

- Read `AGENTS.md`, `TESTING.md`, and package `AGENTS.md` files.
- Inspect current `jj status`.
- Verify shared context symbols and Prompt Workbench export behavior.

During coding:

- Keep changes scoped to Prompt Workbench unless a shared gap is proven.
- Add tests with each phase.
- Avoid broad package migrations.
- Avoid real-model tests.
- Use temp dirs for generated files in tests.
- Keep status messages inert.

Before handoff:

- Run targeted tests.
- Run `bun run typecheck:prompt-workbench`.
- Run broader tests only if scope warrants.
- Report commands run, skipped tests, generated artifacts, and known risks.
