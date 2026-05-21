# 04 — Atomic implementation plan

This plan is intended for autonomous or semi-autonomous coding agents. Each phase should be independently reviewable and independently testable.

## Phase 0 — Preflight and guardrails

1. Re-read repository instructions:
   - `AGENTS.md`
   - `TESTING.md`
   - `packages/prompt-workbench/AGENTS.md`
   - `packages/shared/AGENTS.md`
2. Confirm `jj status` or equivalent to avoid overwriting unrelated changes.
3. Confirm the shared context bundle API is present:
   - `packages/shared/src/prompt/context/index.ts`
   - `packages/shared/package.json` subpath `./prompt/context`
4. Confirm root `package.json` still includes `pi.prompts: ["./commands"]`.
5. Decide whether this implementation will update this RFC status as it proceeds.

Validation: no source changes yet.

## Phase 1 — Define Prompt Workbench-owned export contracts

Goal: add data contracts without wiring commands.

Steps:

1. Add a new Prompt Workbench module for context command export types.
2. Define schema version `prompt.contextCommandExport.v1`.
3. Define data-only types for:
   - static Markdown export options,
   - static Pi command Markdown export options,
   - dynamic context command spec,
   - privacy mode,
   - export diagnostics,
   - command collision policy.
4. Reference shared `PromptContextSourceInput`, `PromptContextBuildOptions`, and render options by import, not by duplicating shape definitions.
5. Add validation/sanitization helpers for dynamic specs:
   - basic object/schema checks,
   - command-name checks,
   - context source validation through `validatePromptContextSources()` or `sanitizePromptContextSources()`,
   - safe defaulting of renderer/budget fields.
6. Add unit tests for valid and invalid specs.

Acceptance criteria:

- Invalid specs return diagnostics, not thrown unstructured errors.
- Source validation delegates to shared context validation.
- No command registration or filesystem writes are added in this phase.

Suggested validation:

- `cd packages/prompt-workbench && bun test test/context-command-types.test.ts`
- `bun run typecheck:prompt-workbench`

## Phase 2 — Build context source adaptation and file services

Goal: convert current Workbench state/context sources into shared context bundle inputs.

Steps:

1. Add a source adapter module.
2. Implement extraction from latest `WorkbenchState`:
   - prepared prompt text from `state.promptArtifact.renderedPrompt.text`, else `state.currentDraft`.
   - context sources from `state.contextSources` and/or `state.contextBundle`.
3. Map Workbench sources to shared sources:
   - `manual-snippet` → `inline-text`,
   - `session-tail` snapshot → `session-snippet`,
   - `last-assistant-message` snapshot → `session-snippet`.
4. Add a future-ready path for explicit file-slice inputs supplied through dynamic export options.
5. Build injected file services for shared builder:
   - `readTextFile` using project-root-resolved paths,
   - optional `statFile` with size/hash if straightforward,
   - optional `resolvePath` rooted at `ctx.cwd`,
   - optional `readArtifact` only for artifacts Prompt Workbench can actually resolve.
6. Enforce privacy defaults:
   - no session-derived source content unless explicitly included,
   - sensitive sources require opt-in,
   - dynamic specs should omit session snapshots unless explicitly requested.
7. Add unit tests with fake state and fake file services.

Acceptance criteria:

- Static export can produce shared source inputs from manual/session context when explicitly allowed.
- Dynamic export prefers file-slice and artifact-ref sources and diagnoses non-rebuildable session sources.
- No duplicated line-range, budget, hash, or rendering logic is introduced.

Suggested validation:

- `cd packages/prompt-workbench && bun test test/context-export-sources.test.ts`
- `bun run typecheck:prompt-workbench`

## Phase 3 — Implement static Markdown artifact rendering

Goal: render `docs/prompts/<slug>.md` content without touching command registration.

Steps:

1. Add a renderer module for standalone Markdown prompt artifacts.
2. Build a shared bundle with `buildPromptContextBundle()` when sources are present.
3. Render context with `renderPromptContextBundleMarkdown()`.
4. Include frontmatter fields:
   - schema/export version,
   - title/description,
   - source artifact id/hash,
   - context bundle schema/hash,
   - privacy mode,
   - exported-at timestamp.
5. Include Markdown sections:
   - prepared prompt,
   - context evidence,
   - omitted/truncated sources,
   - provenance and diagnostics.
6. Write deterministic renderer tests with stable timestamps injected where possible.

Acceptance criteria:

- Output contains the prepared prompt text.
- Output contains `evidence_not_instruction` when context exists.
- Output includes omitted/truncated summaries from the shared bundle.
- Output does not include raw capture or session excerpts unless options allow it.

Suggested validation:

- `cd packages/prompt-workbench && bun test test/context-export-renderer.test.ts`
- `bun run typecheck:prompt-workbench`

## Phase 4 — Implement static Pi prompt-template rendering

Goal: render valid `commands/<slug>.md` content.

Steps:

1. Add command Markdown rendering to the same renderer module or a small sibling module.
2. Generate YAML frontmatter with:
   - `description`,
   - `argument-hint`.
3. Render the prompt body with:
   - snapshot provenance header,
   - prepared prompt text,
   - runtime argument block using `$ARGUMENTS`,
   - optional static context evidence block,
   - evidence/instruction boundary note.
4. Ensure generated command names are lowercase kebab-case unless user explicitly overrides.
5. Add tests using `commands/rfc-handoff.md` as format precedent.
6. Verify `$ARGUMENTS` is never interpolated inside evidence blocks.

Acceptance criteria:

- Output is a valid Pi prompt template according to documented format.
- Command body is usable with or without runtime arguments.
- Static snapshot nature is explicit.
- Context evidence remains marked as untrusted.

Suggested validation:

- `cd packages/prompt-workbench && bun test test/context-export-renderer.test.ts`
- `bun run typecheck:prompt-workbench`

## Phase 5 — Implement path resolution and collision policy

Goal: safely choose and write output paths.

Steps:

1. Add path helper module.
2. Implement slug sanitization.
3. Define default paths:
   - `docs/prompts/<slug>.md` for static Markdown artifacts,
   - `commands/<slug>.md` for static prompt templates,
   - `.pi/prompt-workbench/context-commands/<slug>.context-command.json` for private dynamic specs.
4. Resolve paths relative to `ctx.cwd`/process cwd.
5. Reject path traversal outside the project root unless an explicit absolute output path is supplied and confirmed.
6. Detect existing files and apply collision policy:
   - default fail,
   - `--overwrite` allowed,
   - optional suffix mode.
7. Use `pi.getCommands()` when available to warn about command-name collisions.
8. Add tests for safe paths, collisions, and suffixing.

Acceptance criteria:

- Existing files are not overwritten by default.
- Generated command names/path names are predictable and safe.
- Collision diagnostics include path and command name.

Suggested validation:

- `cd packages/prompt-workbench && bun test test/context-export-paths.test.ts`
- `bun run typecheck:prompt-workbench`

## Phase 6 — Wire static exports into `/prompt:export`

Goal: expose static Markdown and static command export through the existing command.

Steps:

1. Extend export argument parsing for new formats and flags.
2. Preserve existing `artifact-json` and `handoff-envelope-json` behavior exactly.
3. Require a latest `PromptArtifact` or current draft; produce a helpful diagnostic if absent.
4. For static Markdown:
   - build/render artifact content,
   - write to default or requested output,
   - report exact path.
5. For static Pi command:
   - build/render command Markdown,
   - write to `commands/<slug>.md` or requested output,
   - tell user whether `/reload` may be needed.
6. Send success/failure information through UI notifications or inert custom messages with `triggerTurn: false`.
7. Extend argument completions.
8. Add tests with fake Pi and temp directories.

Acceptance criteria:

- Existing JSON export tests still pass.
- New exports write expected files in temp dirs.
- No generated prompt is submitted to the model by Prompt Workbench.

Suggested validation:

- `cd packages/prompt-workbench && bun test test/wave3-product.test.ts test/context-export-renderer.test.ts test/context-export-paths.test.ts`
- `bun run test:prompt-workbench`
- `bun run typecheck:prompt-workbench`

## Phase 7 — Implement dynamic spec loader

Goal: load data-only context command specs without registering runtime commands yet.

Steps:

1. Add search path resolver modeled after `recipe-paths.ts`.
2. Choose environment variable name, e.g. `PROMPT_WORKBENCH_CONTEXT_COMMAND_PATHS`.
3. Load JSON spec files ending in `.context-command.json`.
4. Validate with Phase 1 schema helpers.
5. Record source provenance:
   - scope,
   - path,
   - URI,
   - sha256,
   - precedence.
6. Support override precedence by spec id.
7. Add doctor rendering for loaded specs and diagnostics.
8. Add tests for search order, overrides, malformed JSON, invalid specs, and diagnostics.

Acceptance criteria:

- Loader is deterministic and side-effect free.
- Invalid specs do not crash extension startup.
- Provenance and diagnostics are inspectable.

Suggested validation:

- `cd packages/prompt-workbench && bun test test/context-command-loader.test.ts`
- `bun run typecheck:prompt-workbench`

## Phase 8 — Implement dynamic command map and registration

Goal: register generated Prompt Workbench commands from valid dynamic specs.

Steps:

1. Add command-map builder modeled after `recipe-commands.ts`.
2. Reserve existing core Prompt Workbench commands.
3. Require `prompt:` namespace by default.
4. Diagnose duplicates, reserved names, invalid namespaces, and collisions with recipe commands if loaded in same startup.
5. Register generated commands with `pi.registerCommand()` after core commands.
6. Ensure registration order is documented relative to recipe commands.
7. Add tests using fake Pi.

Acceptance criteria:

- Valid dynamic specs produce commands.
- Reserved core names are skipped with warnings.
- Duplicate commands are deterministic.
- Existing recipe command behavior remains unchanged.

Suggested validation:

- `cd packages/prompt-workbench && bun test test/context-command-commands.test.ts test/extension-registration.test.ts`
- `bun run typecheck:prompt-workbench`

## Phase 9 — Implement dynamic command runner

Goal: generated dynamic commands rebuild context and present a prepared prompt without auto-submitting.

Steps:

1. Add runner module for dynamic specs.
2. Command handler should:
   - wait for idle,
   - parse runtime args,
   - rebuild bundle from spec context sources using shared `buildPromptContextBundle()`,
   - render prompt text with runtime args outside evidence,
   - record diagnostics/omissions,
   - preview/insert/copy in UI or emit inert output in non-UI mode.
3. Reuse existing preview overlay components if feasible, but avoid entangling with model generation paths.
4. Do not call `generateImprovedPrompt()` for direct context commands unless a future mode explicitly requests recipe/model refinement.
5. Do not call `pi.sendUserMessage()`.
6. Add tests proving no auto-submit behavior and correct rebuild from changed fake files.

Acceptance criteria:

- Dynamic command uses current file contents at invocation time.
- Shared provenance reports changed/missing/fresh sources.
- Runtime args are included safely.
- No downstream turn is triggered by the command handler.

Suggested validation:

- `cd packages/prompt-workbench && bun test test/context-command-runner.test.ts`
- `bun run typecheck:prompt-workbench`

## Phase 10 — Wire dynamic spec export into `/prompt:export`

Goal: let users create dynamic command specs from current state/source selection.

Steps:

1. Extend `/prompt:export` with `--format context-command-spec` and/or `--mode dynamic`.
2. Build a spec from:
   - prompt text,
   - command metadata,
   - dynamic file-slice sources when supplied,
   - static snapshot fallback metadata when sources are not rebuildable.
3. Validate before writing.
4. Write to the configured default dynamic spec path.
5. Notify user that `/reload` is needed for the generated command to appear, unless implementation triggers an explicit safe reload flow.
6. Add tests for spec creation and reload guidance.

Acceptance criteria:

- Exported spec can be loaded by the dynamic spec loader.
- Spec does not embed session tail/raw capture by default.
- User receives clear next-step instructions.

Suggested validation:

- `cd packages/prompt-workbench && bun test test/context-command-loader.test.ts test/wave3-product.test.ts`
- `bun run test:prompt-workbench`
- `bun run typecheck:prompt-workbench`

## Phase 11 — Documentation and product polish

Goal: make the feature understandable and safe.

Steps:

1. Update `packages/prompt-workbench/README.md` with:
   - new export formats,
   - examples,
   - static vs dynamic comparison,
   - privacy defaults,
   - reload behavior,
   - command naming/collision behavior.
2. Add or update manual validation docs under `packages/prompt-workbench/docs/` if helpful.
3. Update this RFC decision log/status if implementation chooses different defaults.
4. Add generated artifact hygiene notes if tests create `.pi/prompt-workbench/context-commands/` fixtures.

Acceptance criteria:

- A user can discover how to export a Markdown prompt and a command.
- Documentation explicitly says Prompt Workbench does not submit generated prompts.
- Testing docs or README point to deterministic validation commands.

Suggested validation:

- `bun run test:prompt-workbench`
- `bun run typecheck:prompt-workbench`
- optionally `bun run test:local-gate` before broad handoff.

## Cross-phase implementation checklist

For every phase:

- Preserve existing `/prompt:export` JSON behavior.
- Keep `packages/shared` headless.
- Keep Prompt Workbench preparation-only.
- Use shared context APIs rather than duplicating range/budget/render/hash logic.
- Add narrow deterministic tests.
- Report skipped tests and why.
- Check `jj status` before and after.

## Definition of done

The feature is complete when:

1. A user can export the latest prepared prompt/context to `docs/prompts/<slug>.md`.
2. A user can export a static prompt-template command to `commands/<slug>.md`.
3. A user can export a dynamic context command spec and, after reload, run a generated Prompt Workbench command that rebuilds current-file context.
4. Shared APIs are reused and unchanged except for any separately justified narrow additions.
5. Prompt Workbench does not auto-submit generated prompts.
6. Tests cover source adaptation, rendering, path/collision safety, dynamic loader/registration, and runner no-submit behavior.
7. README/docs explain static vs dynamic modes, privacy, and reload behavior.
