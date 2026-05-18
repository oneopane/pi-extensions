# PAM typed runtime baseline audit

Generated during Phase 0 of the typed runtime implementation plan.

## Current extension entry points

- `agent/extensions/pam/index.ts` is the Pi extension default export. It registers PAM tools, commands, UI status/widgets, message renderers, telemetry handlers, and policy gate hooks.
- `agent/extensions/pam/src/cli.ts` provides the package CLI entrypoint declared as `oneopane-agent-mesh`.
- `agent/extensions/pam/src/selftest-main.ts`, `src/selftest.ts`, and `test/session-search.test.ts` are current validation entry points.

## Current service boundaries

- `src/store.ts`: durable mesh state, event append/replay, prompt snapshots, artifacts, agent/task/run persistence.
- `src/types.ts`: current durable record and request/result types.
- `src/services/index.ts` and `src/services.ts`: service export aggregation.
- `src/services/dispatch.ts`: current run/call/parallel/chain/validate-work orchestration and SDK dispatch handoff. This currently contains `KNOWN_AGENT_ROLES` and `validateWorkService`, which are targeted for removal/migration by the typed runtime plan.
- `src/piAdapter.ts`: dispatch lifecycle, state transitions, current coarse execution policy normalization, semantic event recording.
- `src/sdkDispatch.ts`: Pi SDK bridge using `createAgentSession`, `SessionManager`, event subscription, prompt execution, and fake dispatch for tests.
- `src/policy.ts`: extension-level tool-call policy gates for broad recursive deletes and secret-file writes.
- `src/services/agents.ts`, `messages.ts`, `runs.ts`, `artifacts.ts`, `audits.ts`, `schema.ts`, `sessions.ts`, `tasks.ts`, `inquiries.ts`, `learning.ts`, `improvement.ts`, `gates.ts`: focused services behind registered extension tools/commands.

## Package scripts

From `agent/extensions/pam/package.json`:

- `bun run selftest` -> `bun run src/selftest-main.ts`
- `bun run test` -> `bun test test/session-search.test.ts`
- `bun run lint:artifacts` -> `bun run src/artifactLinter.ts`
- `bun run smoke:real-sdk-events` -> `bun run src/realSdkEventSmoke.ts` (operator-gated by `PAM_REAL_SDK_EVENT_SMOKE=1` because it performs a real model/session call)

No dedicated typecheck or build script currently exists in this package.

## Pi SDK APIs currently confirmed

Current PAM uses Pi SDK imports dynamically from `@earendil-works/pi-coding-agent` or the installed `dist/index.js` fallback.

Confirmed from Pi SDK docs and current code:

- `createAgentSession({ cwd, sessionManager, model, tools, customTools, resourceLoader, settingsManager, ... })`
- `SessionManager.open(path)`, `SessionManager.create(cwd)`, `SessionManager.inMemory()`, `SessionManager.continueRecent(cwd)`, `SessionManager.list(cwd)`, `SessionManager.listAll(cwd)`
- `AgentSession.prompt(text, options)`, `AgentSession.subscribe(listener)`, `AgentSession.abort()`, `AgentSession.dispose()`
- Tool control through `tools`, `customTools`, `defineTool`, `createReadOnlyTools`, `createCodingTools`, and individual tool factories for cwd-specific path resolution.
- System prompt/resource customization through `DefaultResourceLoader` and `systemPromptOverride`.

## Baseline validation

Commands run from `agent/extensions/pam` unless otherwise noted:

```bash
bun run test
PAM_FAKE_SDK_DISPATCH=1 bun run selftest
bun run lint:artifacts
```

Results:

- `bun run test`: passed, 10 tests / 0 failures.
- `PAM_FAKE_SDK_DISPATCH=1 bun run selftest`: passed with `ok: true`.
- `bun run lint:artifacts`: passed with `ok: true`, checked 0 artifacts.

`smoke:real-sdk-events` was identified but not run in Phase 0 because `src/realSdkEventSmoke.ts` intentionally exits unless `PAM_REAL_SDK_EVENT_SMOKE=1` is set for an operator-approved real SDK/model call.

## Working-copy safety note

At Phase 0 start, `jj status` showed preexisting unrelated changes in:

- `agent/extensions/pam/index.ts`
- `agent/extensions/pam/src/services/messages.ts`
- `agent/extensions/pam/src/services/runs.ts`
- `agent/extensions/pam/src/services/schema.ts`

Phase commits must use explicit filesets to avoid mixing those changes with typed runtime work.
