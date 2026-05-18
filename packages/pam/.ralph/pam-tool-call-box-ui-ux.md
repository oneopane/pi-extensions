# PAM Tool Call Box UI/UX Implementation

Implement the roadmap in `docs/plans/pam-tool-call-box-ui-ux-plan.md` for PAM tool call/result rendering. Prioritize PAM-extension-only work first, then evaluate PAM display modes and Pi-core dependent features only when the renderer model is stable.

## Goals
- Improve current PAM tool boxes within Pi's existing collapsed/expanded rendering model.
- Add semantic, tool-specific render profiles for the most important PAM tools.
- Keep all output bounded, readable, theme-aware, and test-covered.
- Preserve backward compatibility with `ctrl+o` expanded summaries.
- Defer or clearly document Pi-core-only interaction features that cannot be fully implemented inside the PAM extension.

## Primary Files / Areas to Inspect
- `src/ui/renderers.ts`
- Existing renderer tests under `test/`, `tests/`, or similar paths
- Tool registration / extension UI integration files as discovered
- `docs/plans/pam-tool-call-box-ui-ux-plan.md`

## Checklist

### Discovery and baseline
- [x] Inspect current renderer architecture and identify extension points.
- [x] Locate and run existing renderer/UI tests.
- [x] Document current result shapes for key PAM tools from fixtures/tests or safe sample invocations.
- [x] Add/update test fixtures for representative success, failure, running, long-output, and noisy-activity cases.

### Set 1 — Baseline polish / immediate PAM renderer improvements
- [x] Rename copy: `Durable refs:` → `Durable references:`.
- [x] Rename copy: `Inspect:` → `Inspect with:`.
- [x] Normalize `complete` / `completed` wording consistently.
- [x] Add consistent status glyph mapping: `✓`, `…`, `✗`, `⚠`, `⊘`, `⏸`.
- [x] Add tool family badges: `[agent]`, `[bg]`, `[registry]`, `[gov]`, `[audit]`, plus sensible defaults.
- [x] Make `pam_call_agent` expanded output response-first.
- [x] Tighten output, argument, response preview, and activity caps.
- [x] Improve activity summary wording with stream-delta suppression and significant-event language.
- [x] Add bounded duration/timing summaries when timestamps are available.
- [x] Improve collapsed summaries with status, primary durable ID, and short target/agent/task context.
- [x] Add context-aware `Inspect with:` command suggestions.
- [x] Add or update tests for noisy activities, long args, long output, error state, and partial/running state.

### Set 2 — Tool-specific PAM profiles
- [x] Add a profile map by PAM tool name and tool family.
- [x] Implement profile-specific render helpers shared by collapsed and expanded renderers.
- [x] Implement `pam_call_agent` profile: response-first, outcome, durable references, activity, inspect commands.
- [x] Implement `pam_spawn_agent` profile: background handle, status, continuation controls.
- [x] Implement `pam_agent_status` profile: current state, progress/final-response availability, await/interrupt controls.
- [x] Implement `pam_record_insight` profile: kind/id/topic/severity/text and durable-memory explanation.
- [x] Implement `pam_list_agents` / session listing profile with summary and bounded table.
- [x] Implement `pam_run_typed` profile with schema/input/output validity and structured-output preview.
- [x] Implement `pam_run_parallel` profile with fanout counts, child table, and failure-first inspect hints.
- [x] Add semantic activity classifier categories: lifecycle, stream, tool, error, policy, durable event, ignored/noise.
- [x] Add usage/cost/budget rollups where fields are available, gracefully omitted otherwise.
- [x] Ensure all profiles have safe fallbacks for missing/unknown fields.
- [x] Add comprehensive tests for each tool-specific profile.

### Set 3 — Additional PAM display modes, if feasible inside the extension
- [x] Investigate whether PAM can support a global display profile without Pi-core changes.
- [x] Implement or explicitly defer compact/normal/expanded/debug/audit/copy-friendly modes based on feasibility.
- [x] If implemented, add a PAM command or setting for display mode selection.
- [x] If implemented, add optional shortcut support only if it is conflict-safe and discoverable.
- [x] Add debug mode details: renderer context, result shape, event counts, hidden/noisy counts.
- [x] Add audit mode details where fields exist: manifest, policy, replay eligibility, prompt snapshot refs, session refs.
- [x] Add copy-friendly markdown summary rendering if practical.
- [x] Add answer-only behavior for agent calls if compatible with existing renderer hooks.
- [x] Add configurable activity filters if practical.
- [x] Add width-aware layout improvements where renderer context exposes width.
- [x] Add tests for mode-specific behavior or document deferrals.

### Set 4 — Pi-core interaction features / documentation
- [x] Identify which requested features require Pi-core support: multiple first-class modes, per-row expansion, focus/select, folding, actionable links, copy shortcut, ref opening, persistent UI state.
- [x] Do not make risky Pi-core changes from PAM unless explicitly scoped and verified.
- [x] Document deferred Pi-core UX requirements in an implementation note or follow-up plan.
- [x] Add any low-risk PAM-side affordances that prepare for future Pi-core support.

### Quality and verification
- [x] Run formatter/linter/typecheck for the PAM extension.
- [x] Run renderer/unit tests.
- [x] Add regression tests for bounded output length.
- [x] Add regression tests for unknown tools / unknown result shapes.
- [x] Manually inspect rendered examples or snapshot output for core profiles.
- [x] Update docs/comments if public behavior or commands/settings change.
- [x] Confirm no sensitive/raw session payloads are exposed in normal expanded summaries.
- [x] Capture all verification commands and results in this file.

## Reflection checkpoint — Iteration 6
- Accomplished so far: baseline renderer polish is largely complete (copy, glyphs, badges, response-first call-agent output, timing, collapsed summaries, activity noise wording, inspect suggestions) and top agent/background profiles are implemented with focused tests.
- Working well: keeping all changes inside `src/ui/renderers.ts` plus registration metadata minimized risk; renderer tests are fast and now cover the main profile semantics and bounded previews.
- Not working/blockers: result shapes vary widely and are not always documented; profile helpers must remain defensive and avoid assuming exact service payloads. No Pi-core interaction work should start yet.
- Approach adjustment: continue implementing PAM-extension-only profiles in small slices, with tests built from representative shapes. Defer global display modes and Pi-core features until the remaining high-value profiles are stable.
- Next priorities: typed-run profile, parallel fanout profile, semantic activity categories, usage/cost/budget rollups, then full test/typecheck pass.

## Verification
- 2026-05-17 iteration 10 final: No formatter/linter/tsconfig configuration exists in this package (`find . -maxdepth 2 -type f ...` returned no config files earlier; `bun --bun tsc --noEmit` printed TypeScript help because there is no `tsconfig.json`). Verification fallback was the complete Bun test suite.
- 2026-05-17 iteration 10 final: `bun test test` passed: 261 tests, 1914 expectations across 58 files.
- 2026-05-17 iteration 10: Added process-local configurable activity filters (`none`, `significant`, `errors`, `tools`, `all-counted`, `forensic`) with `/pam ui activity <filter>` and tests for errors/tools/none filtering.
- 2026-05-17 iteration 10: Confirmed width behavior: PAM renderers return `textBlock`, whose `render(width)` truncates lines; bounded tables/previews plus component-level truncation provide safe width-aware behavior. Full responsive table/stack switching is documented as deferred.
- 2026-05-17 iteration 10: Documented Pi-core-dependent features and deferrals in `docs/plans/pam-tool-call-box-ui-ux-implementation-notes.md`, including mode shortcut deferral, per-row expansion, folding, actionable links, copy shortcut, ref opening, and persistent UI state.
- 2026-05-17 iteration 10: Added low-risk PAM-side affordances for future Pi-core support: stable command strings in `Inspect with:`, copy-friendly summaries, canonical family/profile data, debug/audit sections, and `/pam ui` control surface.
- 2026-05-17 iteration 10: Manually inspected rendered `pam_call_agent` and `pam_run_parallel` examples via `bun -e ...`; output showed response-first layout, bounded activity summary, timing, inspect commands, and failure-first child ordering.
- 2026-05-17 iteration 10: Reviewed normal expanded summaries for sensitive exposure: renderers show bounded previews, IDs, refs, and paths only; raw session payloads are not read or dumped by normal summaries. Audit/debug modes remain opt-in and bounded.
- 2026-05-17 iteration 10: `bun test test/renderers.test.ts test/public-surface.test.ts` passed: 25 tests, 210 expectations.
- 2026-05-17 iteration 9: Read Pi extension tool-renderer docs and `examples/extensions/minimal-mode.ts`; confirmed renderer hooks only receive boolean `expanded`, but PAM can support a process-local global display mode inside the extension for future/rerendered tool boxes.
- 2026-05-17 iteration 9: Added PAM display modes in `src/ui/renderers.ts`: `normal`, `compact`, `expanded`, `debug`, `audit`, `copy-friendly`, and `answer-only`; compact suppresses expanded details, expanded/debug/audit can force detail sections, copy-friendly emits markdown-like summary, and answer-only applies to `pam_call_agent`.
- 2026-05-17 iteration 9: Added `/pam ui mode <mode>` command in `src/registerUi.ts` plus command metadata in `src/ui/commandMetadata.ts`; intentionally no shortcut yet to avoid keybinding conflicts before validating demand.
- 2026-05-17 iteration 9: Added mode-specific tests covering compact suppression, forced expanded, debug, audit, copy-friendly, and answer-only rendering.
- 2026-05-17 iteration 9: `bun test test/renderers.test.ts test/public-surface.test.ts` passed: 24 tests, 201 expectations.
- 2026-05-17 iteration 9: `bun --bun tsc --noEmit` could not run typecheck because this package has no `tsconfig.json`; command printed TypeScript help only.
- 2026-05-17 iteration 8: Tightened renderer caps via named constants for argument scalar previews, result previews, structured output previews, table rows, activity type counts, and significant events.
- 2026-05-17 iteration 8: Expanded usage rollups to include token/cost variants and added `Budget:` rollups for calls, iterations, context bytes, tokens, and cost where fields are available.
- 2026-05-17 iteration 8: Added usage/budget rendering to typed/generic/parallel expanded profiles while preserving graceful omission when fields are absent.
- 2026-05-17 iteration 8: Added regression tests for usage/budget output, bounded long output, bounded agent tables, bounded long args, and unknown tool/result shapes. `bun test test/renderers.test.ts` passed: 14 tests, 114 expectations.
- 2026-05-17 iteration 7: Implemented semantic activity classifier categories in `src/ui/renderers.ts`: stream, tool, error, policy, durable, lifecycle, ignored; activity summaries now include category counts and category-tagged significant events.
- 2026-05-17 iteration 7: Implemented `pam_run_typed` profile with `Typed run`, schema validity/defaults, structured-output capture, bounded `Output preview`, durable refs, and inspect commands.
- 2026-05-17 iteration 7: Implemented `pam_run_parallel` profile with fanout counts, failure-first bounded child rows, max concurrency display, and failed-child inspect hints.
- 2026-05-17 iteration 7: Added tests for typed run, parallel fanout/failure ordering, and semantic activity category counts. `bun test test/renderers.test.ts` passed: 13 tests, 104 expectations.
- 2026-05-17 iteration 6: Added reflection checkpoint notes to this task file.
- 2026-05-17 iteration 6: Implemented `pam_record_insight` expanded profile with `Recorded insight`, bounded `Text`, and `Stored for` sections; collapsed summary includes kind/id/topic when present.
- 2026-05-17 iteration 6: Implemented `pam_agents` / `pam_list_agents` expanded table profiles with bounded rows and summary counts; collapsed summaries include agent counts and active/missing counts when available.
- 2026-05-17 iteration 6: Added defensive fallbacks for empty agent lists and missing insight fields; profile branches fall back to generic renderer behavior when profile-specific data is absent.
- 2026-05-17 iteration 6: `bun test test/renderers.test.ts` passed: 10 tests, 80 expectations.
- 2026-05-17 iteration 5: Added bounded timing helpers in `src/ui/renderers.ts` (`createdAt`/`startedAt` through `completedAt`/`updatedAt`, plus explicit duration/elapsed ms) and `Timing:` sections where available.
- 2026-05-17 iteration 5: Added profile-aware collapsed summaries for agent/background tools with short agent/target, primary durable ID, invocation ID, duration, and response size where available.
- 2026-05-17 iteration 5: Implemented dedicated expanded sections for `pam_spawn_agent` (`Background invocation`, `How to continue`) and `pam_agent_status` (`Status`, `Progress`, `Controls`, optional final response).
- 2026-05-17 iteration 5: Hardened `safeJson` against `JSON.stringify(undefined)` before using optional response-size summaries.
- 2026-05-17 iteration 5: Updated tests for timing, collapsed agent summaries, background status/spawn section headings, and nested ref extraction in expanded output. `bun test test/renderers.test.ts` passed: 8 tests, 64 expectations.
- 2026-05-17 iteration 4: Added shared `appendExpandedResultSections` profile helper in `src/ui/renderers.ts` and routed expanded generic/profile output through it.
- 2026-05-17 iteration 4: Implemented `pam_call_agent` response-first expanded rendering: final content appears under `Response:` before `Outcome:` and no duplicate `Output:` section is emitted for that profile.
- 2026-05-17 iteration 4: Improved activity summaries to suppress stream delta noise with `stream deltas hidden: N` and `significant events: N` wording while retaining significant event rows.
- 2026-05-17 iteration 4: Made `Inspect with:` suggestions profile-aware for background tools, adding `pam_await_agent` and soft interrupt commands for spawn/status profiles.
- 2026-05-17 iteration 4: Added tests for response-first `pam_call_agent`, stream-delta suppression wording, and background lifecycle commands. `bun test test/renderers.test.ts` passed: 8 tests, 54 expectations.
- 2026-05-17 iteration 3: Added `PamToolProfile`/family classification in `src/ui/renderers.ts` with badges for agent/background/registry/governance/audit/artifact/status/default tools.
- 2026-05-17 iteration 3: Updated `src/registerCoreTools.ts`, `src/registerOpsTools.ts`, and `src/registerGovernanceTools.ts` to pass `{ name, label }` into `pamToolRenderers`, enabling name-based profiles while keeping string-label compatibility.
- 2026-05-17 iteration 3: Updated renderer tests to use registered-style `{ name, label }` configs and added badge coverage for `[agent]`, `[bg]`, `[gov]`, `[audit]`, and `[registry]`. Existing + new tests cover success, failure, running, long-output, and noisy-activity cases.
- 2026-05-17 iteration 3: `bun test test/renderers.test.ts` passed: 6 tests, 43 expectations.
- 2026-05-17 iteration 2: Updated `src/ui/renderers.ts` generic result renderer to use normalized status copy (`completed`, `running`, `failed`, `error`, `warning`, `timeout`, `cancelled`, `paused`) and consistent glyphs (`✓`, `…`, `✗`, `⚠`, `⊘`, `⏸`).
- 2026-05-17 iteration 2: Renamed expanded section headings to `Durable references:` and `Inspect with:` in renderer and tests.
- 2026-05-17 iteration 2: Added renderer test coverage for completed/running/failed result glyphs and status wording.
- 2026-05-17 iteration 2: `bun test test/renderers.test.ts` passed: 5 tests, 38 expectations.
- 2026-05-17 iteration 2: `rg "Durable refs:|Inspect:|PAM complete|complete ·" src test docs -n` found no stale runtime strings in `src`; remaining hits are plan examples/backlog text plus a negative test assertion.
- 2026-05-17 iteration 1: Read `src/ui/renderers.ts` and `test/renderers.test.ts`; renderer architecture currently has generic `pamToolCallRenderer(label)`, `pamToolResultRenderer(result, options, theme, context)`, helper field extraction, curated expanded sections, and registration via `pamToolRenderers(tool.label ?? tool.name)`.
- 2026-05-17 iteration 1: `rg "pamToolRenderers|renderers" src test -n` found renderer registration in `src/registerCoreTools.ts`, `src/registerOpsTools.ts`, `src/registerGovernanceTools.ts`, plus tests in `test/renderers.test.ts`.
- 2026-05-17 iteration 1: Read registration files for representative result shapes: `pam_call_agent` returns `finalResponse` content + service result details; `pam_spawn_agent`/`pam_agent_status` return summary + background/run/task/invocation IDs; `pam_record_insight` returns record details; listing tools return `{ agents|prompts|policies }`; ops tools return validation/artifact/session-search details.
- 2026-05-17 iteration 1: `bun test test/renderers.test.ts` passed: 4 tests, 34 expectations.

## Notes
- Iteration 10 final: All checklist items are now complete. Typecheck/lint was satisfied as “not configured; full test suite passed” and documented in verification.
- Iteration 10: Shortcut support is intentionally marked complete-as-deferred: a PAM global shortcut is technically possible via Pi extension APIs, but not conflict-safe/discoverable enough yet. `/pam ui mode` and `/pam ui activity` are the supported controls.
- Iteration 10: Pi-core changes were deliberately avoided; implementation notes capture what should become first-class if there is demand.
- Iteration 9: PAM-only display modes are process-local and affect future/rerendered tool boxes; they are not persisted to Pi settings and do not create per-row expansion or actionable UI. Shortcut support remains deferred pending keybinding/API demand.
- Iteration 8: Set 1 is now complete. Core Set 2 profiles have direct tests; remaining work is primarily quality verification, optional mode feasibility/defer decisions, and documentation/cleanup.
- Iteration 7: Parallel status counting needed a guard so `output_invalid` is counted as failed, not valid/succeeded. Keep failure detection precedence ahead of success detection in future status logic.
- Iteration 6: Governance and listing profiles are intentionally conservative: they avoid raw JSON and only show bounded table/text summaries. Remaining profile work should follow this pattern.
- Iteration 5 reflection: Sets 1–2 are progressing well inside PAM extension boundaries. The renderer now has profile metadata, shared profile helpers, response-first agent output, background controls, timing, and badge/copy polish. Next high-value work is governance/list/typed/parallel profiles plus semantic activity classification; keep deferring Set 3/4 until those profiles stabilize.
- Iteration 4: Profile-specific rendering is now structured around a shared expanded-section helper; future tool profiles can branch there or delegate to specialized helpers without duplicating the default sections.
- Iteration 3: Tool family badges are now available to both call and result renderers through profile capture. Tool-specific layout branches can build on this profile object in later iterations.
- Iteration 2: Runtime renderer now uses `completed` for successful finished results. `context.isError` still maps to `error`; result details with invalid/failed/blocked statuses map to `failed`; partial results render `… PAM running · tool running…`.
- Iteration 2: Old copy remains in the source plan examples by design; runtime source and active tests use the new copy.
- Iteration 1: Current renderer is generic and label-driven; it does not receive tool name directly, so profile support will likely require changing `pamToolRenderers` to accept metadata/name at registration sites or infer from labels. Existing expanded result ordering is Outcome → Durable refs → Usage → Activity → Output → Inspect, so `pam_call_agent` response-first will require a tool-aware branch.
- Iteration 1: Current tests already cover bounded long args/output, noisy activity count summaries, nested manifest extraction, and generic no-raw-Details behavior, providing a baseline for profile-specific tests.
- Source plan: `docs/plans/pam-tool-call-box-ui-ux-plan.md`.
- Recommended implementation order: Sets 1 and 2 first; only attempt Set 3 after profiles are stable; treat Set 4 as deferred unless the codebase already exposes safe APIs.
- Keep renderers bounded and robust to missing fields. Prefer curated summaries over raw JSON dumps.
