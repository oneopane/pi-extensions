# AGENTS.md


## 1. Package role

- Prompt preparation, refinement, artifact generation, preview/export.
- Does not submit prompts.

## 2. Hard boundary

- Must not call `sendUserMessage` with generated prompts.
- Must not invoke tools/PAM/downstream execution.
- Target profiles are inert.

## 3. Main concepts

- Raw capture.
- Recipes.
- Legacy templates.
- Prompt artifacts.
- Target profiles.
- Structured output.
- Refinement patches.
- Export envelopes.

## 4. Recipe architecture

- Recipes are primary.
- Legacy templates compatibility only.
- Recipe search order.
- Generated commands.

## 5. Structured output

- Provider-level `prompt_workbench_output`.
- Codex-first support.
- Fallback text is never executed.
- Invalid optional fields can be sanitized.

## 6. Persistence

- Uses Pi `custom` entries for compact artifact manifests.
- Avoid `custom_message` for artifact persistence.

## 7. UI behavior

- Preview overlay.
- Accept means insert/copy/explicit action, not submit.
- Keys if useful.

## 8. Testing

- `bun run typecheck:prompt-workbench`
- `bun run test:prompt-workbench`
- Real-model canaries only when needed.

## 9. Common pitfalls

- Accidentally creating an execution path.
- Treating target profile as adapter.
- Making recipes built-in again.
- Persisting raw sensitive capture by default.
