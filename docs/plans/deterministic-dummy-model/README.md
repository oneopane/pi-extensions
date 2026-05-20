# RFC: Deterministic Dummy Model for Pi

Status: Draft RFC  
Owner: TBD  
Recommended path: Extension/package first; consider a narrow Pi core PR only after the rule engine and test ergonomics are proven.

## Executive summary

Pi should gain a deterministic, rule-based “dummy model” capability so extension authors can run Pi normally while replacing LLM behavior with scripted model replies. The dummy model should exercise the same agent loop as real models: provider selection, streaming assistant message events, tool calls, tool result feedback, sessions, commands, JSON/RPC event streams, and the interactive TUI.

The recommended first productization is a Pi package/extension, tentatively `pi-dummy-model`, that registers a provider such as `dummy` with a model such as `rulebot` via `pi.registerProvider(..., { streamSimple })`. This is directly supported by Pi’s extension and custom-provider APIs, requires no Pi core fork, and can be tested in this repository as another package under `packages/*`.

A later Pi core PR should be deferred until real usage clarifies what belongs in core. The most likely worthwhile upstreaming would be small ergonomic support: test-provider documentation, easier CLI selection, fixture-friendly defaults, or a stable provider test contract—not a baked-in rule DSL before it has product evidence.

## Navigation

- [01-context-and-existing-system.md](01-context-and-existing-system.md) — current Pi architecture, relevant flows, constraints, evidence.
- [02-proposed-architecture.md](02-proposed-architecture.md) — extension-first architecture, rule model, alternatives, tradeoffs.
- [03-file-level-change-plan.md](03-file-level-change-plan.md) — file inventory and expected changes for extension-first and core-PR paths.
- [04-implementation-plan.md](04-implementation-plan.md) — atomic implementation plan for coding agents.
- [05-testing-rollout-and-risks.md](05-testing-rollout-and-risks.md) — test strategy, rollout, observability, rollback, risks.
- [evidence.md](evidence.md) — exact paths and cited contracts.
- [open-questions.md](open-questions.md) — unresolved questions.
- [decision-log.md](decision-log.md) — decisions and rejected alternatives.

## Repository placement

Repository root verified as:

```text
/Users/oneopane/Documents/code/pi-extensions
```

Selected output directory:

```text
docs/plans/deterministic-dummy-model/
```

`docs/plans/` exists and no existing `docs/plans/deterministic-dummy-model/` content was found before creating this package.

## Recommendation

1. Build `pi-dummy-model` as a Pi extension package first.
2. Register a deterministic provider/model through `ExtensionAPI.registerProvider` and `ProviderConfig.streamSimple`.
3. Keep Pi operating through the normal provider and agent loop rather than intercepting input or bypassing tools.
4. Support tests across SDK, print/JSON, RPC, and interactive/TUI harnesses.
5. Revisit Pi core only for proven, minimal ergonomics after extension adoption.

## Acceptance criteria summary

- A test can launch Pi with the dummy provider/model and no external API key.
- A rule can produce deterministic text streaming.
- A rule can produce deterministic tool calls and consume subsequent tool results.
- JSON/RPC event streams expose the expected message and tool events.
- Interactive TUI tests can use the same provider/model without a special harness.
- Rule fixtures are deterministic, versionable, and debuggable.
