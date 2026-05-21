# 04 — Atomic implementation plan

Each step should be independently reviewable and, where practical, independently testable.

## Phase 0 — Guardrails

1. Confirm clean worktree with `jj status` or `git status --short`.
2. Re-read `AGENTS.md`, `packages/shared/AGENTS.md`, and `TESTING.md`.
3. Do not modify non-shared packages except tests/docs unless a later migration is explicitly approved.

## Phase 1 — Public types and schema

1. Create `packages/shared/src/prompt/context/types.ts`.
2. Define schema version `prompt.contextBundle.v1`.
3. Define input, resolved record, omitted record, budget, render, provenance, and freshness types.
4. Use existing `Json`, `JsonObject`, `PromptArtifactRef`, `PromptArtifactTrust`, and `PromptRenderDiagnostic` types.
5. Add `packages/shared/src/prompt/context/index.ts` exporting only types at first.
6. Add `export * from "./context";` to `packages/shared/src/prompt/index.ts`.
7. Add package subpath export `./prompt/context`.
8. Run `bun run typecheck:shared`.

Review focus: API names, schema version, no runtime side effects.

## Phase 2 — File-slice normalization

1. Implement pure range validation in `file-slices.ts`.
2. Implement `expandLineRanges(ranges, { contextLines, totalLines? })`.
3. Implement `mergeLineRanges(ranges, { mergeGapLines? })`.
4. Implement deterministic range IDs or source IDs when caller omits them.
5. Add unit tests for:
   - valid one-based inclusive ranges
   - invalid zero/negative/reversed ranges
   - context-line expansion at file boundaries
   - overlap and adjacency merging
   - merge-gap behavior
6. Run targeted test file and `bun run typecheck:shared`.

Review focus: deterministic behavior and clear diagnostics.

## Phase 3 — File resolving and provenance

1. Add injected services interface: `readTextFile`, optional `statFile`, optional `resolvePath`, optional `now`.
2. Implement allowed-root path normalization.
3. Resolve file content into line arrays.
4. Compute full-file `sha256`, size bytes, selected excerpt `sha256`, original bytes, rendered bytes.
5. Add freshness status fields but only report `fresh`/`unchecked` initially unless caller provides expected hashes.
6. Add tests using in-memory service stubs, not real filesystem where possible.
7. Add tests for missing file, read error, out-of-bounds ranges, and root escape attempts.

Review focus: safety boundaries and no ambient filesystem dependence except through services.

## Phase 4 — Builder and budget engine

1. Implement `buildPromptContextBundle(sources, options, services)`.
2. Implement `ContextBundleBuilder` as a small ergonomic wrapper over functional build.
3. Preserve source insertion order and explicit priority.
4. Implement per-source and global byte budget behavior.
5. Record omitted sources with stable reasons:
   - `disabled`
   - `empty-source`
   - `budget-exhausted`
   - `read-error`
   - `path-outside-root`
   - `invalid-range`
6. Add tests for priority ordering, omissions, truncation records, and deterministic output hashes.

Review focus: independently usable builder and functional API.

## Phase 5 — Renderers

1. Implement XML-like rendering first.
2. Include untrusted-evidence header and `semantics="evidence_not_instruction"`.
3. Escape XML attributes and content.
4. Add line-numbered code blocks for file slices.
5. Implement Markdown renderer second if still in scope.
6. Use `byteTruncate()` for content budgets.
7. Add tests for exact output snippets, escaping, byte limits, UTF-8 boundaries, and source metadata.

Review focus: stable snapshots without brittle timestamps.

## Phase 6 — Artifact/materializer composition

1. Implement `contextBundleToArtifactRef(bundle)` with `type: "context"`, `trust: "untrusted"`, `sha256`, `sizeBytes`, and optional inline `content`.
2. Implement `contextBundleToPromptFragment(bundle)` returning existing `PromptArtifactFragment` shape.
3. Add tests using `materializePrompt()` to render a context bundle artifact.
4. Verify `PromptRenderManifest.artifactRefs` and truncations are recorded as expected.

Review focus: no changes to `PromptMaterialFragment` union unless strictly necessary.

## Phase 7 — Pi adapter helpers

1. Implement `renderBundleForSessionPrompt(bundle, userPrompt, options)`.
2. Implement `toPiCustomMessage(bundle, options)`.
3. Implement `toPiUserMessageContent(bundle, userPrompt, options)`.
4. Implement `toAgentsFilesOverrideEntry(bundle, options)`.
5. Keep adapter helpers pure; they return data structures but do not call `session.prompt()` or `pi.sendMessage()` themselves.
6. Add shape tests; do not require a live Pi session.

Review focus: headless shared boundary and safe default delivery recommendations.

## Phase 8 — Validation and sanitizer pass

1. Add runtime validation for unknown source inputs.
2. Follow `validatePromptFragment()` style: return `{ ok, issues }` or diagnostics, do not throw for user-data errors.
3. Add sanitizer helpers only where they preserve valid sibling data safely.
4. Add malformed-input tests.

Review focus: caller ergonomics and reliable diagnostics.

## Phase 9 — Documentation and examples

1. Update `packages/shared/README.md` with a concise example.
2. Add API doc comments where public types are non-obvious.
3. Keep examples headless and avoid commands/tools.

Review focus: clear recommended use of custom/user message context vs startup context files.

## Phase 10 — Optional Prompt Workbench migration

Only perform after shared API stabilizes or if explicitly requested.

1. Map Workbench `manual-snippet` to shared `inline-text`.
2. Map Workbench session tail text to shared `session-snippet`.
3. Preserve existing `prompt-workbench.contextBundle.v1` persisted data or add compatibility conversion.
4. Add prompt-workbench tests for unchanged output semantics or intentional migration deltas.

## Validation matrix

Minimum for shared implementation:

```bash
bun run test:shared
bun run typecheck:shared
```

For cross-package exports or Prompt Workbench migration:

```bash
bun run typecheck:src
bun run test:prompt-workbench
bun run typecheck:prompt-workbench
```

Root-wide final validation for large PRs:

```bash
bun run typecheck
bun run test
```

## Implementation agent checklist

- [ ] Read repo and shared package instructions.
- [ ] Preserve `packages/shared` as headless.
- [ ] Add no extension registration, commands, or tools.
- [ ] Use injected services for I/O.
- [ ] Use byte budgets, not character budgets.
- [ ] Record all omissions/truncations.
- [ ] Include provenance hashes.
- [ ] Render context as untrusted evidence.
- [ ] Add deterministic tests before migration.
- [ ] Report commands run and skipped tests.
