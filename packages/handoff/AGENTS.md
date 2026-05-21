# AGENTS.md

## 1. Package role

- Handoff command extension for transferring curated session context into a fresh Pi session.
- Owns handoff variants, prompt assembly, and session-creation ergonomics.

## 2. Hard boundaries

- Do not implement downstream tasks from the handoff command itself.
- Do not mutate project files except through explicit user follow-up in the new session.
- Do not move generic prompt-preparation concerns from Prompt Workbench into this package.
- Do not move durable orchestration or run management from PAM into this package.

## 3. Main concepts

- Handoff variants: RFC/design, implementation, research, debug, review, and testing.
- Generated handoff prompt: self-contained prompt for the next agent.
- Draft mode: create a new session and place the prompt in the editor for review.
- Send mode: create a new session and submit the prompt immediately.

## 4. UX policy

- Prefer editable handoffs by default.
- Make direct variant commands available for fast use.
- Keep generated prompts evidence-based and explicit about uncertainty.
- Preserve parent session linkage when creating new sessions.

## 5. Testing

- `bun run typecheck:handoff`
- `bun run test:handoff`
- Use deterministic unit tests for parsing, variant metadata, and prompt assembly.
- Do not use real-model tests by default.
