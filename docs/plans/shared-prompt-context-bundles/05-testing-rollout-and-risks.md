# 05 — Testing, rollout, and risks

## Testing strategy

Follow `TESTING.md`: cheapest deterministic proof first, package-local iteration, no real LLMs by default.

### Unit tests

Add tests under `packages/shared/test/`.

Recommended coverage:

- File range validation
- Context-line expansion
- Overlap/adjacency/nearby range merging
- UTF-8-safe truncation using `byteTruncate()`
- XML escaping and Markdown rendering
- Provenance hashes and deterministic bundle hashes
- Missing/unreadable file diagnostics
- Path root enforcement
- Source priority and budget exhaustion
- Omitted/truncated source manifests
- `PromptArtifactRef` conversion with `type: "context"`
- `materializePrompt()` integration through existing artifact fragment support
- Pi adapter return shapes without launching Pi

### Integration tests

Initial implementation should not need live Pi. If adapter behavior expands later, use SDK/dummy-model tests rather than real models.

Possible later tests:

- SDK `AgentSession.prompt(renderedText)` smoke with `SessionManager.inMemory()` and dummy model.
- Extension custom-message smoke using dummy model rules if an extension adopts the API.
- Prompt Workbench migration tests proving existing rendered context remains compatible or documenting intentional diffs.

### Commands

Minimum shared validation:

```bash
bun run test:shared
bun run typecheck:shared
```

Before merging broad export or migration work:

```bash
bun run typecheck:src
bun run test
```

## Rollout plan

### Stage 1 — Add shared API without consumers

Ship `@oneopane/shared/prompt/context` and barrel export. No behavior changes for existing extensions.

### Stage 2 — Adopt in one internal caller

Choose a small extension or SDK workflow that needs file-range evidence. Validate ergonomics and rendered context quality.

### Stage 3 — Prompt Workbench compatibility/migration

Migrate only generic pieces from `packages/prompt-workbench/context.ts` after the shared API stabilizes. Preserve Workbench-specific policies in Prompt Workbench.

### Stage 4 — Broader extension reuse

Document adapter recipes for:

- `session.prompt()` with appended bundle text
- `pi.sendMessage()` custom message
- `pi.sendUserMessage()` actual user message
- `DefaultResourceLoader.agentsFilesOverride` for startup context only

## Migration guidance

- New callers should use `prompt.contextBundle.v1` directly.
- Existing Prompt Workbench persisted `prompt-workbench.contextBundle.v1` data should remain readable.
- If migration is needed, add a converter rather than rewriting historical data in place.
- Do not make bundles authoritative session state; they should be reproducible artifacts/evidence attached to prompts or messages.

## Observability

Expose diagnostics and manifests to callers instead of logging internally.

Recommended fields:

- output bytes and sha256
- input/options hashes
- source count, omitted count, truncation count
- per-source original/rendered bytes
- per-source omit/truncate reasons
- freshness status

Pi adapters should place compact metadata in `CustomMessage.details` when available, because `details` is not sent to the LLM but is persisted for extension use.

## Rollback plan

Because Stage 1 adds an unused shared API, rollback is simple:

1. Remove subpath export and barrel export.
2. Remove `packages/shared/src/prompt/context/` files.
3. Remove context tests.
4. No session data migration should be required unless a consumer has persisted bundle metadata.

For migrated consumers, keep compatibility adapters until all persisted data and tests are updated.

## Risks and mitigations

### Risk: prompt injection through source content

Mitigation: render with explicit untrusted evidence semantics; avoid system prompt by default; keep evidence separate from instructions.

### Risk: budget behavior omits critical evidence

Mitigation: source priorities, omitted-source records, deterministic diagnostics, and acceptance criteria requiring visible omissions.

### Risk: stale line ranges after files change

Mitigation: full-file hashes, freshness status, optional expected hash validation at build/send time.

### Risk: path traversal or unintended file disclosure

Mitigation: allowed-root policy, normalized paths, symlink policy, redaction hooks, privacy labels.

### Risk: API overlap with existing prompt materializer

Mitigation: compose through `PromptArtifactRef` and `PromptArtifactFragment`; avoid a new fragment kind initially.

### Risk: shared becomes Pi-runtime-coupled

Mitigation: Pi adapters return plain data only and do not call runtime methods. No registration or side effects.

### Risk: Prompt Workbench migration accidentally changes behavior

Mitigation: migrate after stabilization, with fixtures for old and new rendering, preserving old schema reads.

## Acceptance criteria

- `@oneopane/shared/prompt/context` exists and is importable.
- Callers can build a bundle from multiple file paths and exact one-based line ranges.
- Context lines and range merging behave deterministically.
- Rendered output marks content as untrusted evidence.
- Budgets use UTF-8 bytes and record truncation/omission metadata.
- Bundle/provenance hashes are deterministic excluding generated timestamps.
- Existing prompt materializer can include a rendered context bundle through `PromptArtifactRef` type `context`.
- Pi adapter helpers produce plain data suitable for documented Pi APIs.
- `bun run test:shared` and `bun run typecheck:shared` pass.

## Open risk requiring product decision

Whether the default renderer should be XML-like or Markdown affects prompt readability and model behavior. This RFC recommends XML-like default with Markdown as an option, but implementation should keep renderer selection explicit and test both core formats.
