# 03 — File-level change plan

This plan is implementation-ready but intentionally contains no code changes.

## New files

### `packages/shared/src/prompt/context/types.ts`

Define public types:

- `PromptContextBundleSchemaVersion`
- `PromptContextBundle`
- `PromptContextSourceInput`
- `PromptFileSliceSourceInput`
- `PromptInlineTextSourceInput`
- `PromptArtifactContextSourceInput`
- `PromptContextSourceRecord`
- `PromptContextOmittedSourceRecord`
- `PromptContextBudgetOptions`
- `PromptContextRenderOptions`
- `PromptContextBundleProvenance`
- `PromptContextFreshnessStatus`

Use `Json`/`JsonObject` from `packages/shared/src/prompt/types.ts` and `PromptArtifactRef`/`PromptArtifactTrust` from `artifacts.ts`.

### `packages/shared/src/prompt/context/file-slices.ts`

Implement pure and service-backed file helpers:

- validate line ranges
- expand ranges with context lines
- merge overlapping/nearby ranges
- split text into line table
- render line-numbered excerpts
- compute full-file and excerpt hashes
- enforce allowed-root path policy

No direct global filesystem access in top-level code. File reads should be through injected services such as `readTextFile(path)` and `statFile(path)`.

### `packages/shared/src/prompt/context/builder.ts`

Implement builder and functional build APIs:

- `createPromptContextBundle(options)`
- `PromptContextBundleBuilder`
- `buildPromptContextBundle(sources, options, services)`
- `resolvePromptContextSources(...)`

Builder should preserve insertion order and priority.

### `packages/shared/src/prompt/context/renderer.ts`

Implement renderers:

- `renderPromptContextBundle(bundle, options)`
- `renderPromptContextBundleXml(bundle, options)`
- `renderPromptContextBundleMarkdown(bundle, options)`
- `contextBundleToPromptFragment(bundle, options)`
- `contextBundleToArtifactRef(bundle)`

Rendering should use `byteLength`, `byteTruncate`, `sha256Hex`, and `stableHash` from `packages/shared/src/prompt/hash.ts`.

### `packages/shared/src/prompt/context/manifests.ts`

Define and produce context-specific manifests:

- input hash
- options hash
- output sha256/bytes
- source records
- omitted source records
- truncations
- diagnostics

Compose with existing `PromptRenderManifest` concepts without changing `manifest.ts` initially.

### `packages/shared/src/prompt/context/validation.ts`

Runtime validators/sanitizers for unknown input. Match style of `validatePromptFragment()` and artifact draft validators:

- return diagnostics instead of throwing for user data
- deterministic paths like `$.sources[0].ranges[1].startLine`
- preserve valid siblings where safe

### `packages/shared/src/prompt/context/pi-adapters.ts`

Thin adapter helpers only:

- `renderBundleForSessionPrompt`
- `toPiCustomMessage`
- `toPiUserMessageContent`
- `toAgentsFilesOverrideEntry`

Do not register commands/tools. Do not create sessions. Do not mutate Pi state.

### `packages/shared/src/prompt/context/index.ts`

Barrel exports for the context package.

## Existing files to update

### `packages/shared/src/prompt/index.ts`

Add one export:

```ts
export * from "./context";
```

### `packages/shared/package.json`

Add subpath export:

```json
"./prompt/context": "./src/prompt/context/index.ts"
```

No new runtime dependency should be necessary for the first implementation.

### `packages/shared/src/prompt/types.ts`

Add a constant and type only if implementation chooses central schema constants:

- `PROMPT_CONTEXT_BUNDLE_SCHEMA_VERSION = "prompt.contextBundle.v1"`
- `PromptContextBundleSchemaVersion`

Alternative: define the constant in `context/types.ts` to avoid central-file churn. Recommendation: define in `context/types.ts` first, then move to root `types.ts` only if multiple prompt subsystems use it.

### `packages/shared/src/prompt/diagnostics.ts`

No required change. Context diagnostics can reuse `PromptRenderDiagnosticCode | string`. Add named string constants later only if repeated across tests.

### `packages/shared/src/prompt/manifest.ts`

No required change initially. Do not extend `PromptRenderManifest` until context bundle manifests need first-class materializer support.

### `packages/prompt-workbench/context.ts`

Migration candidate, not part of initial shared implementation unless explicitly scoped. Later update can replace local XML/budget helpers with shared `inline-text`/`session-snippet` sources while preserving Workbench-specific source policy.

### `packages/prompt-workbench/types.ts`

Migration candidate. Eventually map `prompt-workbench.contextBundle.v1` to `prompt.contextBundle.v1` or store both during a compatibility period.

## New tests

Recommended files:

```text
packages/shared/test/prompt-context-file-slices.test.ts
packages/shared/test/prompt-context-builder.test.ts
packages/shared/test/prompt-context-renderer.test.ts
packages/shared/test/prompt-context-pi-adapters.test.ts
```

Follow the deterministic style in:

- `packages/shared/test/prompt-materializer.test.ts`
- `packages/shared/test/prompt-artifacts.test.ts`

## Documentation updates after implementation

- Update `packages/shared/README.md` with a short usage example.
- Optionally add a package-level example under a future docs/examples directory if this becomes public SDK surface.

## Files intentionally not changed

- No extension entrypoints in `packages/*/index.ts`.
- No PAM, Improvement Kit, Hunkdiff, or Dummy Model internals.
- No Pi docs under `docs/pi-docs/`; they are vendor/reference docs in this repo.
