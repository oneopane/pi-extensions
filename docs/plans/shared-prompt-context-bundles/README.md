# Shared Prompt Context Bundles RFC

Status: proposed design, not implemented.

## Executive summary

Pi extensions and SDK callers need an ergonomic way to add precise file line ranges and related evidence to LLM prompts. Today, Pi can accept prompt text/images, startup context files, and extension-injected custom messages, while `@oneopane/shared/prompt` already has prompt fragments, artifact refs, materialization, budgets, diagnostics, hashes, and manifests. The missing layer is a reusable, headless context-bundle abstraction that turns selected artifacts, especially exact file slices, into deterministic prompt evidence with provenance and budget accounting.

Recommendation: add `packages/shared/src/prompt/context/` as a generic SDK-style layer that builds, normalizes, validates, renders, and adapts `prompt.contextBundle.v1` bundles. It should reuse existing `PromptArtifactRef`, `materializePrompt()`, `PromptRenderDiagnostic`, byte/hash helpers, and manifest conventions rather than replacing them.

## High-level design

- Primary API: `ContextBundleBuilder` plus pure helpers for file slices, source records, rendering, hashing, validation, and diagnostics.
- Primary output: rendered text that can be appended to a prompt or injected as a Pi custom message/user message.
- First-class source type: text file slices with exact line ranges, optional context lines, overlap merging, line-numbered rendering, full-file freshness metadata, and rendered-slice hashes.
- Additional source types: inline text snippets, artifact refs, session/conversation snippets, and future binary/image metadata.
- Safety model: render as untrusted evidence, not instructions; include provenance and tamper/freshness status; omit or mark unsafe content according to policy.
- Pi integration: thin adapter helpers only. No commands, tools, extension registration, global state, or import-time Pi runtime side effects.

## Navigation

1. [Context and existing system](./01-context-and-existing-system.md)
2. [Proposed architecture](./02-proposed-architecture.md)
3. [File-level change plan](./03-file-level-change-plan.md)
4. [Implementation plan](./04-implementation-plan.md)
5. [Testing, rollout, and risks](./05-testing-rollout-and-risks.md)
6. [Evidence](./evidence.md)
7. [Open questions](./open-questions.md)
8. [Decision log](./decision-log.md)

## Acceptance criteria

- Extensions can pass ~15 file/range selections and receive deterministic rendered evidence suitable for `session.prompt()` or `pi.sendMessage()`.
- Rendered output identifies source path, selected line ranges, context-line expansion, hashes, and omitted/truncated sources.
- Shared remains headless and generic.
- Existing prompt materializer and artifact APIs remain compatible.
- Tests cover range normalization, UTF-8-safe budgets, rendering, manifests, diagnostics, Pi adapter shape, and Prompt Workbench migration compatibility.
