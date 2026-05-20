# 04 — Atomic Implementation Plan

This plan is designed for autonomous or semi-autonomous coding agents. Each step should be independently reviewable and testable.

## Phase 0 — Preflight

1. Confirm current Pi package version and TypeScript compatibility.
   - Read root `package.json` and installed Pi package exports.
   - Acceptance: implementation agent records exact package versions and no code changes.

2. Decide whether `packages/dummy-model` should be auto-loaded by root `pi.extensions`.
   - Default recommendation: no; tests should load it explicitly with `-e`.
   - Acceptance: documented decision in implementation PR.

## Phase 1 — Package skeleton

3. Create `packages/dummy-model/package.json`.
   - Include package name, type module, dependencies already available in repo, and `pi` manifest if package-level install should expose the extension.
   - Acceptance: package can be installed/loaded as a Pi extension package.

4. Create `packages/dummy-model/tsconfig.json`.
   - Follow existing local package patterns.
   - Acceptance: `tsc -p packages/dummy-model/tsconfig.json` runs or is wired into root typecheck.

5. Create `packages/dummy-model/index.ts` extension entrypoint.
   - Register `dummy/rulebot` provider with placeholder fixed text response.
   - Acceptance: Pi can list/select `dummy/rulebot` when extension is loaded.

## Phase 2 — Minimal provider stream

6. Implement `streamDummyRules` with fixed deterministic text.
   - Use `createAssistantMessageEventStream()`.
   - Push `start`, `text_start`, one or more `text_delta`, `text_end`, `done`, `end`.
   - Acceptance: JSON mode emits deterministic `message_update` text events.

7. Add abort handling.
   - Check `options?.signal?.aborted` before/during delayed chunks.
   - Emit `error` with stop reason `aborted` when appropriate.
   - Acceptance: SDK test aborts a delayed response and sees aborted message.

8. Add deterministic usage defaults.
   - Default all usage/cost fields to zero.
   - Acceptance: assistant message usage is stable and cost is zero.

## Phase 3 — Rule schema and loading

9. Define v1 JSON rule schema.
   - Include `version`, `defaults`, `rules`, `when`, `respond`, `stopReason`.
   - Acceptance: schema rejects unknown or invalid action types with useful errors.

10. Implement config resolution.
   - MVP: `PI_DUMMY_RULES=/path/rules.json`.
   - Optional: `.pi/dummy-model/rules.json` fallback.
   - Acceptance: missing file produces clear startup or provider error.

11. Implement parser/normalizer.
   - Validate unique rule ids.
   - Normalize stop reasons and streaming defaults.
   - Acceptance: unit tests cover valid/invalid fixtures.

## Phase 4 — Matching

12. Build context summarizer.
   - Extract last user text, last assistant text, last tool result name/content, message count, tool list names.
   - Acceptance: unit tests map representative `Context` messages to expected matching view.

13. Implement MVP match predicates.
   - `lastUserIncludes`, `lastUserRegex`, `lastToolResult.toolName`, `lastToolResult.textIncludes`, `messageCount`, `callIndex`.
   - Acceptance: matcher tests cover match/no-match/first-match behavior.

14. Add strict match policy.
   - Default no-match should produce a deterministic assistant error explaining no rule matched.
   - Optional config to return fallback text instead.
   - Acceptance: no-match test is deterministic and debuggable.

## Phase 5 — Response actions

15. Implement `text` action.
   - Support full block and explicit chunks.
   - Acceptance: stream tests assert exact sequence of text events.

16. Implement `thinking` action.
   - Emit `thinking_start`, `thinking_delta`, `thinking_end`.
   - Acceptance: stream tests assert thinking events and final message content.

17. Implement `toolCall` action.
   - Emit `toolcall_start`, `toolcall_delta`, `toolcall_end` with stable ids.
   - Set final `done.reason` to `toolUse` if any tool call is present unless explicitly overridden.
   - Acceptance: Pi executes a built-in test tool/read tool in SDK or JSON mode.

18. Implement `error` action.
   - Emit assistant `error` event with deterministic `errorMessage`.
   - Acceptance: JSON/RPC event stream exposes error message and no tool execution occurs.

19. Implement optional delays.
   - Delays must be deterministic and abort-aware.
   - Acceptance: TUI/streaming tests can observe progressive deltas without flake.

## Phase 6 — Integration tests

20. Add SDK integration test: text response.
   - Use `DefaultResourceLoader({ additionalExtensionPaths })`, `SessionManager.inMemory()`, `SettingsManager.inMemory()`.
   - Acceptance: no external API key, exact assistant text.

21. Add SDK integration test: tool call loop.
   - Rule 1 emits `read package.json`; rule 2 reacts to `toolResult`.
   - Acceptance: tool execution events and final deterministic text are observed.

22. Add JSON mode smoke test.
   - Spawn `pi --mode json --no-extensions -e ./packages/dummy-model/index.ts --provider dummy --model rulebot --no-session "..."`.
   - Acceptance: JSONL contains expected message/tool events.

23. Add RPC smoke test.
   - Spawn `pi --mode rpc ...`, send prompt command, parse LF-delimited JSONL.
   - Acceptance: response success plus deterministic event sequence.

24. Add interactive/TUI smoke test.
   - Use `pilotty` or equivalent once API is verified.
   - Acceptance: launch real Pi, type prompt, assert visible deterministic output and/or tool row.

## Phase 7 — Ergonomics and docs

25. Write package README.
   - Include CLI, JSON, RPC, SDK, and TUI examples.
   - Acceptance: a new extension author can copy a fixture and command.

26. Add diagnostics.
   - Trace selected rule id and match summary when enabled.
   - Acceptance: trace logs do not appear by default and are stable when enabled.

27. Add fixture authoring guidance.
   - Explain first-match wins, deterministic ids, no-match policy, and tool-result matching.
   - Acceptance: documented examples cover multi-turn tool flow.

## Phase 8 — Evaluate core PR

28. Collect friction points from implementation/tests.
   - Examples: awkward CLI invocation, inability to pass fixture path, missing stable timestamps, provider API gaps.
   - Acceptance: written report with evidence.

29. Propose narrowly scoped core PR only if justified.
   - Acceptance: PR scope excludes unproven rule DSL unless maintainers request it.

## Implementation agent checklist

- [ ] No external model API or API key required.
- [ ] No non-deterministic randomness.
- [ ] Rule files are versioned and validated.
- [ ] Provider stream emits valid `AssistantMessageEventStream` order.
- [ ] Tool calls use stable ids.
- [ ] `AbortSignal` is respected.
- [ ] No-match behavior is deterministic.
- [ ] Tests cover text, tool calls, errors, JSON, RPC, SDK, and eventually TUI.
- [ ] Docs include copy-paste commands.
- [ ] Any proposed Pi core change is separately justified.
