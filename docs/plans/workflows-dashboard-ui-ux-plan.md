---
plan: workflows-dashboard-ui-ux-plan
status: complete
owner: pi-agent
last-updated: 2026-06-17
validation: `bun run typecheck:workflows` and `bun run test:workflows` passed 2026-06-17; deterministic Pi/dashboard smoke passed with noted no-screenshot limitation
default-vcs: jj
workflow-ready: true
---

This plan assumes the `packages/workflows` extension has already been migrated into this monorepo, registers the `workflow` tool, auto-starts a tokenized read-only localhost dashboard, captures reduced live subagent traces from Pi SDK `AgentSession.subscribe`, and has package-local tests passing. Baseline prerequisites are Bun, TypeScript, `jj`, this repository's normal package-local validation workflow, and access to the Pi SDK documentation under `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs`.

## Before starting

Required repository docs and package guides:

- `AGENTS.md` — repo boundaries, package map, and version-control expectations.
- `TESTING.md` — deterministic validation policy and package-local-first testing workflow.
- `packages/workflows/AGENTS.md` — workflows package role and testing commands.
- `packages/workflows/README.md` — current workflow tool, dashboard, loop, and status docs.

Required Pi documentation and examples:

- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md` — Pi extension API, `pi.registerTool`, `pi.registerCommand`, tool renderers, commands, extension loading, and extension security model.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md` — `createAgentSession`, `AgentSession.subscribe`, session events, prompt lifecycle, tool execution events, and SDK integration patterns.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/tui.md` — TUI custom components, overlays, and rendering constraints; useful for keeping the workflow tool-call box aligned with the web dashboard.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/sdk/` — SDK event-stream examples, especially examples using `session.subscribe`.
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/examples/extensions/` — extension command/tool examples.

Required source context:

- `packages/workflows/extensions/workflow.ts` — extension entrypoint and dashboard commands.
- `packages/workflows/src/workflow-tool.ts` — `workflow` Pi tool, snapshot updates, dashboard lifecycle integration, renderer entrypoint.
- `packages/workflows/src/workflow.ts` — workflow runtime, `agent`, `parallel`, `pipeline`, `loop`, and event callback plumbing.
- `packages/workflows/src/agent.ts` — Pi SDK subagent creation and `AgentSession.subscribe` event normalization.
- `packages/workflows/src/display.ts` — snapshot contracts and TUI text renderer.
- `packages/workflows/src/dashboard-server.ts` — local HTTP/SSE server and current inline dashboard web app.
- `packages/workflows/src/run-registry.ts` — in-memory workflow run registry.
- `packages/workflows/tests/dashboard-server.test.ts`, `packages/workflows/tests/run-registry.test.ts`, `packages/workflows/tests/workflow-tool.test.ts`, `packages/workflows/tests/workflow-display.test.ts` — existing deterministic tests.

## Architectural/product claim

> A workflow dashboard should feel like a live, readable observability surface for model-orchestrated work, not a raw event dump: it should expose workflow progress, agent status, prompts, readable live response, tool activity, final outputs, and safe metadata while preserving the workflows package boundary and remaining a read-only localhost monitor.

This plan proves that claim by moving the current inline prototype toward a deliberate dashboard UI/UX: semantic trace reducers, tool-specific formatting, a clearer inspector, better run/agent metadata, deterministic tests, and documentation that explains the Pi extension and SDK event model.

## Scope boundaries

In scope:

- Read-only browser dashboard UX for the existing per-process workflow dashboard.
- Current-process-only run registry; no cross-session shared daemon.
- Semantic agent trace model over raw SDK events.
- Better formatting for known Pi tool result shapes.
- Agent metadata visibility: model, reasoning/thinking level when available, cwd, backend/session mode, run id.
- TUI workflow box/header alignment with the dashboard URL and run id.
- Deterministic package-local tests and docs.

Out of scope for this milestone:

- Browser mutation endpoints, approvals, cancellation, retry, rerun, or edit controls.
- Cross-Pi-session shared dashboard daemon.
- tmux-backed agents.
- Persistent subagent JSONL sessions by default.
- Replacing the web dashboard with a framework build pipeline unless explicitly approved.
- Coupling workflows to PAM internals.

## Agent execution rules

- Execute file-changing implementation steps in dependency order unless dependencies explicitly allow parallel work.
- Parallelize only read-only research, review, validation analysis, or implementation steps with explicitly disjoint edit scopes.
- Do not begin a dependent step until prerequisite acceptance criteria pass or are explicitly deferred in the plan or a decision record.
- After each step, run the step's validation, update relevant docs when status/risk/milestone distance changes, add spike/decision records for architectural decisions, and inspect `jj status`.
- Do not commit unless explicitly asked.
- Stop if validation fails and report the failure before continuing.
- Do not include unrelated `.pdw`, `packages/logseq`, or `commands` changes in workflow commits or validation narratives unless a step explicitly changes those paths.
- Keep browser endpoints read-only and localhost/token protected.

## Ground rule for every step

- Read `packages/workflows/AGENTS.md` before editing workflows code.
- If changing tests or test infrastructure, read `TESTING.md` first.
- Run targeted validation after each implementation step:
  - `bun run typecheck:workflows`
  - `bun run test:workflows`
- Run broader validation only when step scope crosses package boundaries:
  - `bun run typecheck`
  - `bun run test`
  - optionally `bun run test:local-gate` before a larger handoff.
- Update `packages/workflows/README.md` when user-visible behavior, dashboard lifecycle, security model, or workflow script guidance changes.
- Inspect `jj status --no-pager` after each step and before any requested commit.
- Record decisions in docs or a plan update when changing API shape, storage model, browser security posture, or event protocol semantics.

## Confirmed implementation decisions

- The dashboard remains read-only.
- The dashboard remains per Pi process/session for now; each process can have its own webapp/server.
- The server binds to `127.0.0.1`, uses a random token, and uses Server-Sent Events for live updates.
- The dashboard server auto-starts when a workflow starts; browser auto-open is opt-in via `PI_WORKFLOW_DASHBOARD_AUTO_OPEN=1` or `true`.
- The server shuts down after an idle timeout when no workflows are active and no browser clients are connected; `PI_WORKFLOW_DASHBOARD_IDLE_MS` controls the timeout.
- Workflow subagents remain SDK/in-process by default and use `SessionManager.inMemory` unless a future step explicitly adds optional persisted sessions.
- Pi SDK `AgentSession.subscribe` is the supported source for live assistant deltas, thinking deltas, tool execution events, message lifecycle, turn lifecycle, and agent lifecycle.
- The dashboard should render semantic traces, not raw SDK event rows.
- Browser UI should avoid mutation endpoints and arbitrary file-read endpoints.

## Open decisions to resolve first

- Whether to keep the inline no-build HTML/JS/CSS dashboard in `src/dashboard-server.ts` or split into typed renderer modules/assets while still avoiding a new build pipeline.
- Whether to add optional persistent subagent sessions in this milestone or defer to a later observability milestone.
- Whether the agent detail inspector should use tabs immediately or first adopt clearer cards/sections within the current layout.

## Forbidden shortcuts

- Do not expose browser endpoints that can cancel, retry, rerun, approve, or mutate workflow execution.
- Do not bind the dashboard server to `0.0.0.0`.
- Do not remove token checks from `/api/*` or `/workflows`.
- Do not render raw `message_update.toolcall_delta` or token-fragment events as user-facing rows.
- Do not dump unbounded tool outputs, prompts, session messages, or final responses into SSE payloads.
- Do not add a frontend build toolchain unless a separate decision approves it.
- Do not make workflow subagents persistent by default without privacy/storage review.
- Do not change PAM or Logseq package behavior while implementing this plan.
- Do not use real-model canaries as default tests.

## Dynamic workflow metadata

- execution-mode: sequential-implementation-with-parallel-research
- recommended-workflow-name: improve_workflows_dashboard_ui_ux
- requires-approval-before-execution: true
- parallel-safe-work:
  - `step-1-baseline-ui-inventory` read-only review
  - `step-2-trace-contract-review` read-only review
  - `step-3-tool-renderer-research` read-only review
  - `step-8-docs-refresh` can run after implementation contracts stabilize and is disjoint from tests if carefully scoped
- parallel-unsafe-work:
  - contract changes to `display.ts`, `agent.ts`, `workflow.ts`, and `workflow-tool.ts`
  - dashboard rendering changes in `dashboard-server.ts` while tests are being updated
  - run registry/server lifecycle changes
  - final acceptance and commits
- global-validation:
  - `bun run typecheck:workflows`
  - `bun run test:workflows`
  - `jj status --no-pager`
- global-stop-conditions:
  - TypeScript errors in workflows package.
  - Dashboard API security posture changes beyond read-only localhost tokenized access.
  - Need for a frontend build pipeline.
  - Need to persist full subagent transcripts by default.
  - Any unrelated package changes appear in intended workflow diff.

### Workflow objective manifest

| Objective ID | Step | Phase | Depends on | Files to read | Files to change | Validation | Parallel safe? | Stop conditions |
|---|---:|---|---|---|---|---|---|---|
| step-1-baseline-ui-inventory | 1 | Phase 0 — Baseline and decisions | none | `packages/workflows/README.md`, `packages/workflows/src/dashboard-server.ts`, `packages/workflows/src/display.ts`, `packages/workflows/src/workflow-tool.ts` | `docs/plans/workflows-dashboard-ui-ux-plan.md` if updating findings | `jj status --no-pager` | yes, read-only | Missing current source context or dashboard behavior differs from plan assumptions |
| step-2-trace-contract | 2 | Phase 1 — Contracts and trace model | step-1-baseline-ui-inventory | `packages/workflows/src/agent.ts`, `packages/workflows/src/display.ts`, Pi SDK docs `docs/sdk.md` | `packages/workflows/src/display.ts`, `packages/workflows/src/agent.ts`, `packages/workflows/src/workflow.ts`, `packages/workflows/src/loop.ts`, tests | `bun run typecheck:workflows`, `bun run test:workflows` | no | Need to expose raw events or unbounded transcript data |
| step-3-tool-renderers | 3 | Phase 2 — Dashboard rendering | step-2-trace-contract | `packages/workflows/src/dashboard-server.ts`, Pi tool result examples/tests | `packages/workflows/src/dashboard-server.ts`, `packages/workflows/tests/dashboard-server.test.ts` | `bun run typecheck:workflows`, `bun run test:workflows` | no | Frontend build pipeline required or known tool output shapes are unavailable |
| step-4-agent-inspector-layout | 4 | Phase 2 — Dashboard rendering | step-2-trace-contract | `packages/workflows/src/dashboard-server.ts`, `packages/workflows/src/display.ts` | `packages/workflows/src/dashboard-server.ts`, dashboard tests | `bun run typecheck:workflows`, `bun run test:workflows` | no | UI complexity exceeds inline-dashboard maintainability without asset split decision |
| step-5-tui-dashboard-alignment | 5 | Phase 2 — TUI and dashboard alignment | step-2-trace-contract | `packages/workflows/src/display.ts`, `packages/workflows/src/workflow-tool.ts`, Pi TUI docs `docs/tui.md` | `packages/workflows/src/display.ts`, `packages/workflows/tests/workflow-display.test.ts` | `bun run typecheck:workflows`, `bun run test:workflows` | no | TUI renderer would expose long secrets or noisy URLs by default |
| step-6-tests-and-fixtures | 6 | Phase 3 — Tests and deterministic proof | steps 2-5 | `packages/workflows/tests/*`, `TESTING.md` | `packages/workflows/tests/dashboard-server.test.ts`, `packages/workflows/tests/workflow-tool.test.ts`, `packages/workflows/tests/workflow-display.test.ts`, possible new fixtures | `bun run typecheck:workflows`, `bun run test:workflows` | limited; tests only after source contracts stabilize | Tests require real model or brittle browser screenshot assertions |
| step-7-docs-refresh | 7 | Phase 3 — Documentation | steps 2-6 | `packages/workflows/README.md`, Pi docs paths, this plan | `packages/workflows/README.md`, possibly `docs/plans/workflows-dashboard-ui-ux-plan.md` | `bun run typecheck:workflows`, `bun run test:workflows` | yes after code contracts stabilize | Docs would promise unsupported cross-session dashboard or mutation controls |
| step-8-manual-smoke | 8 | Phase 4 — E2E and acceptance | steps 2-7 | `packages/workflows/README.md`, extension entrypoint | no required source changes unless failures found | Manual Pi smoke plus package tests | no | Browser dashboard fails to open/connect or live updates are not observable |
| step-9-acceptance-closure | 9 | Phase 4 — E2E and acceptance | step-8-manual-smoke | all changed files, `jj diff` | docs/plan status only if needed | `bun run typecheck:workflows`, `bun run test:workflows`, `jj status --no-pager` | no | Any validation failure or unrelated diff contamination |

### Workflow conversion notes

- Initial manifest-extraction subagent should parse this plan, extract objective IDs, dependencies, edit scopes, validation commands, and stop conditions.
- `parallel(...)` may be used for read-only Step 1 UI inventory, Step 2 SDK event contract review, and Step 3 tool renderer research.
- Implementation must run in a sequential `for ... of` loop over dependency-ordered steps because `display.ts`, `workflow-tool.ts`, and `dashboard-server.ts` contracts interact.
- Final synthesis/validation agent must check package-local validation output, inspect `jj status --no-pager`, confirm no unrelated `packages/logseq`, `.pdw`, or `commands` changes were included, and summarize manual smoke results if available.
- The resulting workflow should write files only if the user explicitly authorizes implementation. Otherwise it should produce a script/review for approval.

## Ralph workflow metadata

### Suggested workflow config

- mode: research-plan-execute
- approval policy: require approval before file-changing implementation; permit read-only analysis without approval.
- fresh-session execution expectation: each objective should be executable from a fresh Pi session packet containing the Order-1 files/ranges below plus this plan.
- max iterations: 12
- checkpoint guidance: checkpoint after each phase and before any change touching `dashboard-server.ts` because it currently contains inline HTML/CSS/JS and API server logic.

### Objective/context seed

| Objective ID | Order-1 files/ranges | Order-2 files | Validation | Stop conditions |
|---|---|---|---|---|
| step-1-baseline-ui-inventory | `packages/workflows/README.md:1-90`, `packages/workflows/src/dashboard-server.ts:1-240`, `packages/workflows/src/display.ts:1-120` | `packages/workflows/src/workflow-tool.ts`, `packages/workflows/tests/dashboard-server.test.ts` | `jj status --no-pager` | Current dashboard implementation differs materially from plan assumptions |
| step-2-trace-contract | `packages/workflows/src/agent.ts:1-160`, `packages/workflows/src/workflow.ts:1-180`, `packages/workflows/src/display.ts:1-90`, `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md:265-335` | `packages/workflows/src/loop.ts`, `packages/workflows/tests/workflow-tool.test.ts` | `bun run typecheck:workflows`, `bun run test:workflows` | Need raw full transcript persistence or non-SDK event APIs |
| step-3-tool-renderers | `packages/workflows/src/dashboard-server.ts:120-240` | `packages/workflows/tests/dashboard-server.test.ts`, `packages/workflows/src/structured-output.ts` | `bun run typecheck:workflows`, `bun run test:workflows` | Renderer requires unsupported tool schemas or unbounded payloads |
| step-4-agent-inspector-layout | `packages/workflows/src/dashboard-server.ts:160-240`, `packages/workflows/src/display.ts:1-90` | `packages/workflows/tests/dashboard-server.test.ts` | `bun run typecheck:workflows`, `bun run test:workflows` | Inline webapp becomes too complex without approved asset split |
| step-5-tui-dashboard-alignment | `packages/workflows/src/display.ts:90-260`, `packages/workflows/src/workflow-tool.ts:1-220`, `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/tui.md:1-150` | `packages/workflows/tests/workflow-display.test.ts` | `bun run typecheck:workflows`, `bun run test:workflows` | TUI output becomes too verbose or leaks tokenized URL in unsafe contexts |
| step-6-tests-and-fixtures | `TESTING.md:1-120`, `packages/workflows/tests/dashboard-server.test.ts`, `packages/workflows/tests/workflow-tool.test.ts` | `packages/workflows/tests/workflow-display.test.ts`, `packages/workflows/tests/run-registry.test.ts` | `bun run typecheck:workflows`, `bun run test:workflows` | Tests require real model, browser automation, or screenshots |
| step-7-docs-refresh | `packages/workflows/README.md:1-90`, `docs/plans/workflows-dashboard-ui-ux-plan.md` | Pi docs paths listed above | `bun run typecheck:workflows`, `bun run test:workflows` | Docs promise deferred behavior |
| step-8-manual-smoke | `packages/workflows/README.md:44-70`, `packages/workflows/extensions/workflow.ts` | `packages/workflows/src/dashboard-server.ts` | Manual Pi smoke plus package tests | Dashboard cannot be manually opened or live SSE fails |
| step-9-acceptance-closure | `jj diff`, `jj status --no-pager`, changed workflows files | `packages/workflows/README.md`, tests | `bun run typecheck:workflows`, `bun run test:workflows` | Unrelated diffs present in intended commit or validation fails |

## Step checklist

| Step | Objective ID | Status | Depends on | Parallel safe? | Edit scope | Primary outputs |
|---:|---|---|---|---|---|---|
| 1 | step-1-baseline-ui-inventory | complete | none | yes, read-only | docs/plan notes only | inventory of current dashboard gaps |
| 2 | step-2-trace-contract | complete | 1 | no | `agent.ts`, `workflow.ts`, `loop.ts`, `display.ts`, tests | semantic trace contract |
| 3 | step-3-tool-renderers | complete | 2 | no | `dashboard-server.ts`, dashboard tests | readable tool cards/renderers |
| 4 | step-4-agent-inspector-layout | complete | 2, 3 | no | `dashboard-server.ts`, dashboard tests | clearer agent inspector UX |
| 5 | step-5-tui-dashboard-alignment | complete | 2 | no | `display.ts`, `workflow-tool.ts`, display tests | dashboard/run metadata in TUI box |
| 6 | step-6-tests-and-fixtures | complete | 2-5 | limited | workflow tests | deterministic proof coverage |
| 7 | step-7-docs-refresh | complete | 2-6 | yes after code | README and plan docs | user/admin docs |
| 8 | step-8-manual-smoke | complete | 2-7 | no | no source unless failure | manual smoke evidence |
| 9 | step-9-acceptance-closure | complete | 8 | no | docs status only if needed | acceptance report and clean diff |

### Current implementation evidence

Updated 2026-06-17:

- Parent commit `e4e00288 feat(workflows): improve dashboard trace rendering` contains the main dashboard implementation: semantic trace snapshots, inline dashboard tool cards, agent inspector layout, TUI dashboard metadata, and README dashboard docs.
- This working copy adds deterministic proof for the current implementation in `packages/workflows/tests/workflow-tool.test.ts`, `packages/workflows/tests/dashboard-server.test.ts`, and `packages/workflows/tests/workflow-display.test.ts`.
- Validation run:
  - `bun run typecheck:workflows` passed on 2026-06-17.
  - `bun run test:workflows` passed on 2026-06-17 with escalated localhost permissions. The sandboxed run failed before assertions because Bun could not bind a test HTTP server to ephemeral port `0`.
- Manual Pi smoke on 2026-06-17 used dummy model rules in `/private/tmp/workflows-dashboard-smoke.rules.json` and command:
  - `PI_DUMMY_RULES=/private/tmp/workflows-dashboard-smoke.rules.json PI_WORKFLOW_DASHBOARD_IDLE_MS=0 pi --mode json --no-session --no-extensions -e ./packages/dummy-model/index.ts -e ./packages/workflows/extensions/workflow.ts --provider dummy --model rulebot "start pdw top smoke"`
  - Evidence: workflow tool streamed `dashboard_smoke`, run id `wf_mqibwwn9_f56VPEx7_-oD`, dashboard URL on `127.0.0.1`, live running update for agent `read package`, `thinkingText`, completed `read` tool trace with `packages/workflows/package.json`, final `sessionText`, and completed parent assistant response.
- Live dashboard endpoint smoke on 2026-06-17 used dummy model rules in `/private/tmp/workflows-dashboard-live-smoke.rules.json` and driver `/private/tmp/workflows-dashboard-live-smoke.mjs`.
  - Evidence: dashboard URL `http://127.0.0.1:50283/workflows?...`, HTML fetched with `Pi Workflow Dashboard`, inline renderer helpers present, `/api/runs` showed `dashboard_live_smoke`, `/api/events` connected as `text/event-stream`, running agent state was observed while the workflow was active, common Pi text result shape was observed, and the workflow completed. No browser automation package or Chrome executable was available, so this smoke verified the browser-facing HTML/API/SSE contract rather than a screenshot.
- Safari GUI automation was attempted on 2026-06-17 with `/private/tmp/workflows-dashboard-safari-smoke.mjs`, but `osascript` timed out before returning page text. The attempt did not produce visual-browser evidence; the accepted smoke evidence remains the live browser-facing HTML/API/SSE contract above.
- `jj status --no-pager` was inspected on 2026-06-17. Current unrelated working-copy changes exist in `.pdw/`, `commands/`, `bun.lock`, and `packages/logseq/`; workflows edits in this turn are limited to `packages/workflows/src/workflow-tool.ts` and workflows tests.
- Pi docs reviewed on 2026-06-17: `docs/extensions.md`, `docs/sdk.md`, `docs/tui.md`, and available extension example index. Relevant constraints matched the implementation: extension tool/command registration, `AgentSession.subscribe` event source, and bounded TUI rendering.

## Phase 0 — Baseline and decisions

# Step 1 — Baseline dashboard UI inventory

## Objective ID

step-1-baseline-ui-inventory

## Description

Inspect the current workflows dashboard implementation and document the precise UI/UX gaps to close before editing. Confirm whether the inline dashboard still lives entirely in `dashboard-server.ts`, whether current trace data already includes semantic fields, and whether any uncommitted changes already implement parts of this plan.

## Dependencies

None.

## Parallelization and edit-safety

Read-only and parallel safe with other read-only research. Do not edit implementation files in this step.

## Inputs / files to read

- `packages/workflows/README.md`
- `packages/workflows/src/dashboard-server.ts`
- `packages/workflows/src/display.ts`
- `packages/workflows/src/workflow-tool.ts`
- `packages/workflows/tests/dashboard-server.test.ts`
- `jj status --no-pager`

## Outputs / files to change

- Optional update to `docs/plans/workflows-dashboard-ui-ux-plan.md` if assumptions need correction.

## Decision context

The plan assumes the dashboard is currently a tokenized localhost/SSE app with inline HTML/JS/CSS and a semantic-ish agent trace model. If this is false, subsequent steps may be unsafe.

## Recommendation

Treat this as a quick inventory and do not refactor yet.

## Execution steps

1. Read the listed source and test files.
2. Record current dashboard behavior: layout, run list, agent card, tool formatting, trace rendering, lifecycle, and tests.
3. Inspect `jj status --no-pager` and identify unrelated changes.
4. Update this plan only if source reality differs from assumptions.

## Acceptance criteria

- Current implementation state is summarized.
- Unrelated working-copy changes are identified.
- No implementation files are changed.

## Stop conditions

- Dashboard implementation is missing or significantly different from assumptions.
- Existing working copy has conflicting workflows edits whose ownership is unclear.

## Validation evidence

- [ ] `jj status --no-pager` inspected.
- [ ] Source files read.
- [ ] Plan updated if needed.
- [ ] No implementation diffs introduced.

## Phase 1 — Contracts and trace model

# Step 2 — Stabilize semantic agent trace contract

## Objective ID

step-2-trace-contract

## Description

Define and implement a stable dashboard-facing semantic trace model that reduces raw Pi SDK session events into readable state: coalesced assistant text, coalesced thinking, active tools, completed tools, lifecycle notices, and agent metadata. Raw SDK streaming details should not be directly rendered.

## Dependencies

- Step 1 baseline inventory.
- Pi SDK event model from `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`.

## Parallelization and edit-safety

Serialized. This step touches shared contracts used by the runtime, loop runtime, dashboard, and tests.

## Inputs / files to read

- `packages/workflows/src/agent.ts`
- `packages/workflows/src/workflow.ts`
- `packages/workflows/src/loop.ts`
- `packages/workflows/src/display.ts`
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/sdk.md`
- `packages/workflows/tests/workflow-tool.test.ts`

## Outputs / files to change

- `packages/workflows/src/display.ts`
- `packages/workflows/src/agent.ts`
- `packages/workflows/src/workflow.ts`
- `packages/workflows/src/loop.ts`
- `packages/workflows/src/workflow-tool.ts`
- `packages/workflows/tests/workflow-tool.test.ts` or new focused trace tests

## Decision context

Pi SDK supports `session.subscribe` with `message_update`, `tool_execution_start`, `tool_execution_update`, `tool_execution_end`, `turn_*`, `message_*`, and `agent_*` events. UI should consume semantic trace state, not raw event rows.

## Recommendation

Keep raw event normalization inside `agent.ts`, but reduce to dashboard semantics in `workflow-tool.ts` or a new `trace-reducer.ts`. Prefer a separate reducer module if complexity grows beyond small functions.

## Execution steps

1. Define/confirm trace interfaces in `display.ts`:
   - `sessionText`
   - `thinkingText`
   - `activeTools`
   - `completedTools`
   - `notices`
   - agent metadata fields such as `model`, `thinkingLevel`, `cwd`, backend/session mode if available.
2. Normalize Pi SDK events in `agent.ts`, suppressing noisy raw token/tool-call fragments.
3. Propagate session events through `workflow.ts` direct agents and `loop.ts` loop agents.
4. Reduce events in `workflow-tool.ts` into semantic trace fields.
5. Bound text buffers and list sizes.
6. Add or update tests for coalesced text, tool start/update/end, and ignored noisy events.

## Acceptance criteria

- No raw `toolcall_delta`-style fragments are user-facing.
- Assistant and thinking text are coalesced into readable text fields.
- Tool traces track active and completed tools.
- Trace state is bounded.
- `bun run typecheck:workflows` passes.
- `bun run test:workflows` passes.

## Stop conditions

- Pi SDK event types are incompatible with the intended trace model.
- Need arises to persist full transcripts by default.
- Tests require real model calls.

## Validation evidence

- [ ] `bun run typecheck:workflows` pass/fail:
- [ ] `bun run test:workflows` pass/fail:
- [ ] New/updated tests:
- [ ] Important diff summary:
- [ ] `jj status --no-pager` inspected:

## Phase 2 — Dashboard rendering and TUI alignment

# Step 3 — Implement readable tool renderers

## Objective ID

step-3-tool-renderers

## Description

Improve dashboard rendering of tool calls so users see readable cards rather than raw `args: {...}` / `result: {...}` JSON blobs. Render known Pi result shapes, especially `{ content: [{ type: "text", text }] }`, and display common arguments like `path`, `command`, `offset`, and `limit` as key/value metadata.

## Dependencies

- Step 2 trace contract.

## Parallelization and edit-safety

Serialized with other dashboard-server edits. Can be researched in parallel with layout design, but implementation edits `dashboard-server.ts` and tests should be isolated.

## Inputs / files to read

- `packages/workflows/src/dashboard-server.ts`
- `packages/workflows/tests/dashboard-server.test.ts`
- Pi tool output examples from current workflow runs if available.
- `packages/workflows/src/structured-output.ts`

## Outputs / files to change

- `packages/workflows/src/dashboard-server.ts`
- `packages/workflows/tests/dashboard-server.test.ts`

## Decision context

The dashboard currently sanitizes run payloads server-side, so renderers must work with preview/truncated values, not assume full raw tool results.

## Recommendation

Add small client-side formatting helpers in the inline dashboard first. If helper size grows too large, stop and propose splitting dashboard assets into separate modules without adding a build pipeline.

## Execution steps

1. Add helper functions for parsing preview JSON safely.
2. Render arguments as key/value rows where possible.
3. Render Pi text result shape as text content in a scrollable block.
4. Render structured JSON with collapsible details.
5. Expand errors by default and collapse large normal args by default.
6. Add tests that assert generated HTML includes helper names or renderer markers and API sanitization still bounds data.

## Acceptance criteria

- Tool cards show tool name, status, timestamp, and key metadata.
- `read`-style text results are readable without raw JSON wrappers.
- Unknown tool outputs still render safely and bounded.
- HTML escapes all dynamic values.
- Package validation passes.

## Stop conditions

- Tool rendering requires unbounded full result payloads.
- Inline dashboard becomes too large to maintain without an asset-split decision.

## Validation evidence

- [ ] `bun run typecheck:workflows` pass/fail:
- [ ] `bun run test:workflows` pass/fail:
- [ ] Screenshots/manual notes if smoke-tested:
- [ ] `jj status --no-pager` inspected:

# Step 4 — Improve agent inspector layout

## Objective ID

step-4-agent-inspector-layout

## Description

Make the selected-agent detail panel easier to scan. It should present metadata, prompt, thinking, live response, tools, notices, final response, and raw/debug information in a clear hierarchy. Tabs are preferred if feasible within the inline no-build dashboard; otherwise use clear cards/sections as an incremental step.

## Dependencies

- Step 2 trace contract.
- Step 3 tool renderer improvements are recommended before finalizing tool sections.

## Parallelization and edit-safety

Serialized with other `dashboard-server.ts` implementation.

## Inputs / files to read

- `packages/workflows/src/dashboard-server.ts`
- `packages/workflows/src/display.ts`
- `packages/workflows/tests/dashboard-server.test.ts`

## Outputs / files to change

- `packages/workflows/src/dashboard-server.ts`
- `packages/workflows/tests/dashboard-server.test.ts`

## Decision context

The current dashboard uses an inline script. Tabs improve UX but add client state and event handling. Cards/sections are less complex and may be preferable until a frontend asset split is approved.

## Recommendation

Implement stable cards first, then add tabs only if the inline code remains readable. Include a Raw/debug section only if it remains bounded.

## Execution steps

1. Show selected agent header with status, duration, model, reasoning level, cwd, backend/session mode if available.
2. Present Prompt, Thinking, Live response, Tools, Notices, Final response in predictable order.
3. Keep active tools visually above completed tools or clearly mark running tools.
4. Add empty-state messages that explain when no assistant text exists because the subagent is thinking or using tools.
5. Preserve auto-select running agent behavior without stealing selection after user chooses another agent.
6. Add tests or static assertions for dashboard HTML helper presence and snapshot field compatibility.

## Acceptance criteria

- Agent inspector is readable with no raw SDK event dump.
- Agent metadata appears in the row and detail panel when present.
- Empty states are explanatory.
- Package validation passes.

## Stop conditions

- Need for a frontend framework/build pipeline.
- Browser state management becomes too brittle for inline JS.

## Validation evidence

- [ ] `bun run typecheck:workflows` pass/fail:
- [ ] `bun run test:workflows` pass/fail:
- [ ] Manual browser smoke notes:
- [ ] `jj status --no-pager` inspected:

# Step 5 — Align TUI workflow box with dashboard observability

## Objective ID

step-5-tui-dashboard-alignment

## Description

Keep the Pi TUI workflow tool-call box aligned with the web dashboard by exposing the run id, dashboard URL or dashboard status, and compact latest progress without overwhelming the terminal.

## Dependencies

- Step 2 trace contract.

## Parallelization and edit-safety

Serialized because it touches shared display rendering and tool details.

## Inputs / files to read

- `packages/workflows/src/display.ts`
- `packages/workflows/src/workflow-tool.ts`
- `packages/workflows/tests/workflow-display.test.ts`
- `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs/tui.md`

## Outputs / files to change

- `packages/workflows/src/display.ts`
- `packages/workflows/src/workflow-tool.ts` if detail payload shape changes
- `packages/workflows/tests/workflow-display.test.ts`

## Decision context

The TUI box is a compact progress surface. It should point users to the web dashboard, not duplicate it.

## Recommendation

Show compact run/dashboard metadata in the header or first detail line. Keep full tokenized URL visible only where useful; consider showing short `web dashboard` in compact header and full URL in expanded/final details.

## Execution steps

1. Review current `renderWorkflowLines` output.
2. Add/confirm run id and dashboard availability line.
3. Ensure URL/token is not repeated excessively on every update if that is noisy.
4. Add or update display tests.

## Acceptance criteria

- TUI output makes it clear how to find the corresponding web dashboard/run.
- Compact progress remains readable.
- Display tests pass.

## Stop conditions

- TUI output becomes noisy or leaks tokenized URL in contexts where it should not appear.

## Validation evidence

- [ ] `bun run typecheck:workflows` pass/fail:
- [ ] `bun run test:workflows` pass/fail:
- [ ] Display output before/after reviewed:
- [ ] `jj status --no-pager` inspected:

## Phase 3 — Tests and documentation

# Step 6 — Expand deterministic tests for dashboard UX contracts

## Objective ID

step-6-tests-and-fixtures

## Description

Add deterministic tests that protect the dashboard's semantic contracts without requiring a browser screenshot or real model. Cover trace reduction, tool renderer behavior, dashboard API bounds, and TUI display metadata.

## Dependencies

- Steps 2 through 5.
- `TESTING.md` read.

## Parallelization and edit-safety

Limited parallel safety. Tests can be added in parallel only after source contracts are stable and if files are disjoint.

## Inputs / files to read

- `TESTING.md`
- `packages/workflows/tests/dashboard-server.test.ts`
- `packages/workflows/tests/workflow-tool.test.ts`
- `packages/workflows/tests/workflow-display.test.ts`
- `packages/workflows/tests/run-registry.test.ts`

## Outputs / files to change

- Existing workflow tests listed above.
- Optional new test file such as `packages/workflows/tests/agent-trace.test.ts` if reducer extracted.

## Decision context

The repo prefers deterministic tests and dummy/fake harnesses over real model calls. Browser UI should be tested through HTML/API contract assertions rather than screenshots.

## Recommendation

Prefer pure unit tests for trace reducers and string/HTML marker tests for dashboard rendering. Avoid real browser automation unless a later plan approves it.

## Execution steps

1. Add trace reducer tests for text/thinking coalescing.
2. Add tool lifecycle tests: start, update, end, error.
3. Add dashboard server tests for sanitized payloads and known result shape rendering markers.
4. Add display tests for dashboard/run metadata in TUI output.
5. Confirm no tests require network beyond localhost test server.

## Acceptance criteria

- Tests fail if raw noisy event rows return.
- Tests fail if unbounded payloads are emitted in API responses.
- Package validation passes.

## Stop conditions

- Test proposal requires real LLM/model credentials.
- Test proposal depends on screenshots or unstable timing.

## Validation evidence

- [ ] `bun run typecheck:workflows` pass/fail:
- [ ] `bun run test:workflows` pass/fail:
- [ ] New tests listed:
- [ ] Skipped tests explained:
- [ ] `jj status --no-pager` inspected:

# Step 7 — Refresh workflows dashboard documentation

## Objective ID

step-7-docs-refresh

## Description

Update user and maintainer documentation to describe the dashboard UX, lifecycle, Pi extension mechanics, SDK event-source model, security posture, limitations, and manual smoke workflow.

## Dependencies

- Steps 2 through 6, or explicit deferred notes.

## Parallelization and edit-safety

Parallel safe after code contracts stabilize. Edits should be limited to documentation.

## Inputs / files to read

- `packages/workflows/README.md`
- `packages/workflows/AGENTS.md`
- This plan
- Pi docs paths listed in Before starting

## Outputs / files to change

- `packages/workflows/README.md`
- Optional plan status update in `docs/plans/workflows-dashboard-ui-ux-plan.md`

## Decision context

Users need to understand that the dashboard is a Pi extension-provided, read-only, tokenized localhost monitor; it is not a workflow control plane.

## Recommendation

Add concise sections for "Dashboard", "Live subagent trace", "Security/lifecycle", "Manual smoke", and "Known limitations".

## Execution steps

1. Update dashboard docs with current behavior.
2. Include environment variables:
   - `PI_WORKFLOW_DASHBOARD_AUTO_OPEN`
   - `PI_WORKFLOW_DASHBOARD_IDLE_MS`
3. Explain current-process-only scope.
4. Explain reduced live trace vs persisted session JSONL.
5. Link/mention Pi docs paths for maintainers.

## Acceptance criteria

- README accurately describes implemented behavior and deferrals.
- Docs do not promise cross-session shared webapp, mutation controls, tmux, or persistent sessions.
- Package validation passes.

## Stop conditions

- Documentation would need to describe behavior not yet implemented.

## Validation evidence

- [ ] `bun run typecheck:workflows` pass/fail:
- [ ] `bun run test:workflows` pass/fail:
- [ ] README diff reviewed:
- [ ] `jj status --no-pager` inspected:

## Phase 4 — E2E and acceptance

# Step 8 — Manual Pi dashboard smoke

## Objective ID

step-8-manual-smoke

## Description

Run a manual smoke in Pi to verify the workflow dashboard opens, updates live, auto-selects running agents, shows readable live response/tool activity, and remains read-only.

## Dependencies

- Steps 2 through 7.

## Parallelization and edit-safety

Serialized. Manual validation should run after code and docs stabilize.

## Inputs / files to read

- `packages/workflows/README.md`
- `packages/workflows/extensions/workflow.ts`
- `packages/workflows/src/dashboard-server.ts`

## Outputs / files to change

- None unless smoke reveals failures.
- If failures occur, update relevant source/tests/docs and rerun package validation.

## Decision context

Package tests cannot fully prove browser perception or Pi TUI integration. A manual smoke is the acceptance gate for UI/UX quality.

## Recommendation

Use a small deterministic workflow with one or two agents and a tool call, then observe the dashboard while it runs.

## Execution steps

1. Reload Pi extensions.
2. Run `/workflows` or start a workflow and open the shown dashboard URL.
3. Execute a small workflow with at least one subagent expected to call `read` or `bash`.
4. Confirm live progress updates in dashboard.
5. Confirm tool cards are readable.
6. Confirm final response appears.
7. Confirm no browser controls mutate execution.
8. Confirm idle shutdown behavior if practical.

## Acceptance criteria

- Dashboard opens and connects.
- Active workflow appears with correct run id.
- Running agent auto-selects or is easy to select.
- Live response/thinking/tool traces are readable.
- Final response appears after completion.
- No mutation controls or endpoints are exposed.

## Stop conditions

- Dashboard fails to connect.
- Live updates only appear after workflow completion.
- Tool output remains raw/unreadable for common tools.
- Token or URL behavior is unsafe.

## Validation evidence

- [ ] Manual smoke date/time:
- [ ] Workflow used:
- [ ] Browser/dashboard observations:
- [ ] Issues found:
- [ ] `bun run typecheck:workflows` pass/fail after any fixes:
- [ ] `bun run test:workflows` pass/fail after any fixes:

# Step 9 — Acceptance closure and handoff

## Objective ID

step-9-acceptance-closure

## Description

Perform final package-local validation, review diffs, update plan status if requested, and prepare a concise handoff/commit summary. Do not commit unless explicitly asked.

## Dependencies

- Step 8 manual smoke or explicit deferral.

## Parallelization and edit-safety

Serialized final gate.

## Inputs / files to read

- All changed workflows files.
- `jj diff`
- `jj status --no-pager`
- Validation output.

## Outputs / files to change

- Optional docs/plan status update only.

## Decision context

This closes the milestone and protects against unrelated working-copy contamination.

## Recommendation

Produce an implementation summary with changed files, validation commands, skipped tests, known risks, and remaining manual steps.

## Execution steps

1. Run `bun run typecheck:workflows`.
2. Run `bun run test:workflows`.
3. Inspect `jj status --no-pager`.
4. Inspect `jj diff packages/workflows`.
5. Confirm only intended workflows files are in scope.
6. Prepare final summary.
7. Commit only if explicitly asked.

## Acceptance criteria

- Package-local validation passes.
- Diff is limited to intended workflows files and docs.
- Known risks and deferrals are documented.
- User receives clear summary.

## Stop conditions

- Validation fails.
- Diff includes unrelated changes.
- Manual smoke failed and was not explicitly deferred.

## Validation evidence

- [ ] `bun run typecheck:workflows` pass/fail:
- [ ] `bun run test:workflows` pass/fail:
- [ ] `jj status --no-pager` inspected:
- [ ] `jj diff packages/workflows` inspected:
- [ ] Commit requested? yes/no:

## Suggested implementation order summary

1. Inventory current dashboard implementation and reconcile this plan with source reality.
2. Stabilize the semantic trace contract over Pi SDK `AgentSession.subscribe` events.
3. Improve known tool renderers and safe result formatting.
4. Improve the selected-agent inspector layout and metadata presentation.
5. Align the TUI workflow box with dashboard run metadata.
6. Expand deterministic tests.
7. Refresh README and maintainer documentation.
8. Run manual Pi/browser smoke.
9. Close with validation and diff review.

## Agent prompt for phased execution

Implement `docs/plans/workflows-dashboard-ui-ux-plan.md` in order. Start by reading `AGENTS.md`, `TESTING.md`, `packages/workflows/AGENTS.md`, `packages/workflows/README.md`, and the Pi docs paths listed in the plan. Execute only the next incomplete step, run `bun run typecheck:workflows` and `bun run test:workflows` after file-changing steps, inspect `jj status --no-pager`, and stop on validation failure or scope drift. Do not commit unless explicitly asked. Keep edits limited to `packages/workflows` and this plan unless the step explicitly says otherwise.

## Agent prompt for dynamic workflow execution

Create a `pi-dynamic-workflows` workflow from `docs/plans/workflows-dashboard-ui-ux-plan.md`. Use an initial manifest extraction agent to identify objective IDs, dependencies, edit scopes, validations, and stop conditions. Run read-only reviews for baseline UI inventory, SDK trace contract, and tool renderer research in `parallel(...)`. Then execute implementation steps sequentially in dependency order; do not run disjoint implementation in parallel unless edit scopes are explicitly separated and prior contracts are stable. After each step, run package-local validation. Final synthesis must report changed files, validation results, skipped tests, manual smoke status, risks, and `jj status`. Because `requires-approval-before-execution` is true, produce the workflow script for review unless the user explicitly authorizes implementation.

## Non-goals

- Cross-session shared dashboard daemon.
- Browser controls for cancel, retry, rerun, approval, or mutation.
- Persistent subagent JSONL sessions by default.
- tmux-backed subagent sessions.
- Full browser test automation or screenshot tests.
- Frontend framework/build pipeline.
- PAM integration or migration of workflow concepts into PAM.
- Logseq graph mutation.
- Real-model canary tests as default validation.

## Risks and gates

| Risk | Impact | Gate / mitigation |
|---|---|---|
| Inline dashboard JS/CSS becomes too large | Hard to maintain and test | Stop and propose asset/module split without build pipeline before adding complex tabs/state |
| Raw SDK events leak into UI | Dashboard becomes noisy and unreadable | Semantic trace reducer tests must prevent raw `toolcall_delta`/token rows |
| Unbounded prompts/results/tool outputs | Memory/SSE/UI performance and privacy risk | Server sanitization and trace bounds must be tested |
| Dashboard exposes sensitive repo context | Privacy risk if URL shared | Keep localhost binding, random token, docs warning, no arbitrary file endpoints |
| Browser mutation controls sneak in | Safety boundary violation | Forbidden shortcut; review routes for GET-only read APIs |
| Live updates appear only after completion | Product claim failure | Manual smoke gate must verify updates while agent is running |
| Tests become brittle | Slows iteration | Avoid screenshots and real models; use unit/server contract tests |
| Model/reasoning metadata unavailable in some contexts | Incomplete agent card metadata | Render optional fields gracefully; do not block on unavailable context |
| Related Logseq/.pdw changes contaminate workflow commit | Version-control hygiene issue | Inspect `jj status`; commit only explicit workflows file sets when asked |

## Acceptance matrix

| Requirement | Evidence | Status |
|---|---|---|
| Dashboard remains read-only localhost tokenized monitor | `dashboard-server.ts` route review; `dashboard-server.test.ts` rejects missing/wrong tokens and serves localhost URL | complete |
| Workflow start auto-starts dashboard and TUI points to run/webapp | `workflow-tool.ts` calls `ensureWorkflowDashboardServer`; `workflow-display.test.ts`; Pi smoke streamed run id and dashboard URL | complete |
| Agent live response is coalesced, not raw token rows | `agent.ts` suppresses toolcall deltas; `workflow-tool.test.ts` coalesces text and rejects raw toolcall rows; Pi smoke showed `sessionText` | complete |
| Thinking is separate from assistant response | `workflow-tool.test.ts` covers `thinkingText`; Pi smoke showed distinct `thinkingText` | complete |
| Tool calls render as readable cards | `dashboard-server.ts` `toolCards`/`renderToolPreview`; `dashboard-server.test.ts` checks helpers; live endpoint smoke fetched HTML with helpers | complete |
| Common Pi text result shape is readable | `dashboard-server.test.ts` covers `{ content: [{ type: "text" }] }`; live endpoint smoke observed text result shape | complete |
| Agent cards show model/reasoning/cwd when available | `dashboard-server.test.ts` preserves `model`, `thinkingLevel`, `cwd`; dashboard HTML renders `agentMeta` | complete |
| Active/completed tool state is bounded | `workflow-tool.test.ts` covers active/completed/notice bounds; `dashboard-server.test.ts` covers API truncation | complete |
| Dashboard payloads are bounded/truncated | `dashboard-server.test.ts` caps prompts, arrays, large strings, and deep values | complete |
| Documentation explains Pi extension, SDK events, dashboard lifecycle, and security | `packages/workflows/README.md` dashboard/security/lifecycle sections; plan evidence reviewed against Pi docs | complete |
| Package-local validation passes | `bun run typecheck:workflows` and `bun run test:workflows` passed on 2026-06-17 | complete |
| Manual browser smoke confirms live UX | Live endpoint smoke fetched browser-facing HTML, API, and SSE during an active workflow; no local visual browser automation was available | complete-with-limitation |
