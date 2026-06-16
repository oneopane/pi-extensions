---
plan: logseq-pi-extension-two-phase-implementation
status: draft
owner: oneopane
last-updated: 2026-06-15
validation:
  - plan-only; no implementation changes made
  - repository context inspected; no tests run
  - jj status inspected before plan write
default-vcs: jj
---

This plan assumes the target repository is `/Users/oneopane/Documents/code/pi-extensions`, a Bun/TypeScript Pi extension monorepo, and that the installed desktop Logseq is classic/OG Logseq `0.10.15` using Markdown files under `~/Documents/logseq`. The plan intentionally avoids modifying Logseq itself: Phase 1 proves a safe filesystem-backed Pi extension, then a mandatory stop gate requires explicit approval before Phase 2 adds an opt-in live bridge through a local Logseq plugin.

## Before starting

Read these first, in order:

1. `AGENTS.md`
2. `TESTING.md`
3. `README.md`
4. `package.json`
5. `docs/pi-docs/extensions.md`
6. `docs/pi-docs/packages.md`
7. `packages/hunkdiff/AGENTS.md`
8. `packages/hunkdiff/pi-extension/index.ts`
9. `packages/hunkdiff/pi-extension/schemas.ts`
10. `packages/hunkdiff/pi-extension/cli.ts`
11. `packages/shared/AGENTS.md`
12. `packages/shared/src/storage/index.ts`
13. External Logseq references from the design spike. If temp clones are missing, reclone read-only into a temp directory:
    - `git clone --depth=1 https://github.com/logseq/og.git <tmp>/og`
    - `git clone --depth=1 --branch 0.10.15 https://github.com/logseq/logseq.git <tmp>/logseq-0.10.15`
14. External Logseq source files to inspect or summarize in a spike record:
    - `src/main/logseq/api.cljs`
    - `libs/src/LSPlugin.ts`
    - `libs/src/LSPlugin.user.ts`
    - `src/main/frontend/handler/plugin.cljs`
    - `src/main/frontend/handler/repo.cljs`
    - `src/main/frontend/handler/file.cljs`
    - `src/main/frontend/fs.cljs`
    - `src/main/frontend/config.cljs`
    - `deps/graph-parser/src/logseq/graph_parser.cljs`
    - `deps/graph-parser/src/logseq/graph_parser/extract.cljc`
    - `deps/graph-parser/src/logseq/graph_parser/util.cljs`
    - `deps/db/src/logseq/db/schema.cljs`
15. Local user graph samples, read-only unless a test fixture is explicitly created:
    - `~/Documents/logseq/pages/`
    - `~/Documents/logseq/journals/`
    - `~/.logseq/plugins/`
    - never `~/.logseq/graphs/*.transit` for mutation.

## Architectural/product claim

> A Pi extension can safely and usefully interact with classic Logseq without taking a runtime dependency on Logseq internals by treating the graph directory as the Phase 1 source of truth, then optionally adding a local, authenticated Logseq plugin bridge for live editor/DataScript affordances after the filesystem workflow is proven.

The plan proves two claims separately:

1. **Phase 1 claim:** Filesystem-backed tools can discover, read, search, and append/create Markdown graph content while preserving Logseq’s file watcher as the synchronization boundary.
2. **Phase 2 claim:** A live bridge can add current-page/current-block/DataScript/live-insert capability without replacing Phase 1 or weakening local security boundaries.

## Agent execution rules

- Execute steps in order unless dependencies explicitly allow parallel work.
- Do not begin a dependent step until prerequisite acceptance criteria pass or are explicitly deferred in `docs/progress.md`.
- After each step:
  - run the validation listed for that step;
  - update `docs/progress.md` when status, risk, milestone distance, or active gate state changes; create it if absent;
  - add spike/decision records for architectural decisions under `docs/spikes/` or `docs/decisions/` as appropriate;
  - inspect `jj status --no-pager` and record notable unrelated changes.
- Do not commit unless explicitly asked.
- Stop if validation fails and report the failure before continuing.
- Do not proceed from Phase 1 to Phase 2 until Step 8’s stop gate is explicitly approved by the user.

## Ground rule for every step

For every implementation step, use this baseline command pattern from the repository root:

```bash
cd /Users/oneopane/Documents/code/pi-extensions
jj status --no-pager
```

After `packages/logseq` scripts exist, prefer narrow validation while iterating:

```bash
bun run typecheck:logseq
bun run test:logseq
```

At phase gates, run broader validation:

```bash
bun run typecheck
bun run test
bash scripts/check-generated-artifacts.sh
jj status --no-pager
```

Before final acceptance, run the canonical local gate unless explicitly deferred:

```bash
bun run test:local-gate
```

Documentation expectations for every step:

- Update `packages/logseq/README.md` when user-facing behavior, install steps, command/tool names, or limitations change.
- Update `TESTING.md` and root `README.md` when new package scripts or smoke flows are added.
- Update `docs/progress.md` for status/risk/gate movement.
- Record irreversible or protocol-affecting decisions in `docs/decisions/`.
- Record exploratory findings in `docs/spikes/`.

## Confirmed implementation decisions

- Create a new package: `packages/logseq`.
- Register the user-facing Phase 1 Pi extension from `packages/logseq/index.ts` via the root `package.json` Pi manifest once package tests exist.
- Use model-facing tool names prefixed with `logseq_`.
- Use command names prefixed with `/logseq` or `/logseq:*`.
- Phase 1 reads and writes Markdown/Org graph files directly; it must not edit DataScript transit cache files.
- Default graph discovery may include `~/Documents/logseq`, but tools must accept an explicit graph root and must validate all paths stay inside the selected graph.
- Phase 1 mutation scope is intentionally small: create pages, append to pages/journals, and optionally replace exact text/blocks only after deterministic tests exist.
- Phase 2 is opt-in and local-only. It uses a Logseq plugin installed under `~/.logseq/plugins/pi-bridge` or a user-selected equivalent.
- Phase 2 protocol must include a local secret/token or equivalent pairing handshake before exposing live Logseq API calls.
- Phase 2 must preserve Phase 1 fallback behavior if Logseq is closed, the plugin is absent, or the bridge is disconnected.

## Open decisions to resolve first

These are not blockers for Phase 1, but must be resolved before or during Step 9:

- **Resolved recommendation:** Phase 2 should start with a small JSON-RPC-like protocol over a single localhost WebSocket. Keep HTTP+WebSocket as a fallback only if WebSocket-only debugging or plugin constraints prove problematic.
- **Resolved recommendation:** Start with package-local plugin source and manual install documentation. Use build-free JavaScript only if the first plugin remains tiny; prefer a package-local TypeScript bundle once protocol/client code grows.
- **Resolved recommendation:** Do not auto-install the Logseq plugin initially. A future helper command may copy/symlink the plugin only after the trust model and manual smoke are proven.
- **Resolved recommendation:** Expose narrow high-level live tools only. Do not provide a generic `logseq.Editor.*` passthrough.

## Forbidden shortcuts

- Do not edit `~/.logseq/graphs/*.transit`, IndexedDB, or Application Support cache as a source of truth.
- Do not inject JavaScript into the Logseq Electron process outside the normal Logseq plugin system.
- Do not hardcode `~/Documents/logseq` as the only supported graph.
- Do not allow path traversal outside a graph root, including symlink escapes.
- Do not use shell-string commands for user-provided paths; use Node `fs` APIs or argv-array process calls.
- Do not add real-model tests to the default gate.
- Do not make Phase 2 bridge startup automatic without explicit user opt-in.
- Do not proceed past Step 8 without explicit user approval.
- Do not silently skip validation; if a command is skipped, record why.
- Do not add generic Logseq parsing utilities to unrelated packages unless they are genuinely headless and needed by multiple packages.

## Step checklist

| Step | Status | Depends on | Primary outputs |
|---|---:|---|---|
| Step 1 — Baseline, spike record, and scope freeze | Not started | None | `docs/spikes/logseq-og-codebase-research.md`, `docs/progress.md` |
| Step 2 — Create `packages/logseq` skeleton and repository wiring | Not started | Step 1 | Package scaffold, root scripts, root Pi manifest entry |
| Step 3 — Graph resolver and path-safety core | Not started | Step 2 | Graph discovery, root validation, path normalization tests |
| Step 4 — Logseq Markdown filename and journal codec | Not started | Step 3 | Filename/title mapping, journal naming helpers, fixtures |
| Step 5 — Phase 1 read/search tools and commands | Not started | Steps 3-4 | `logseq_*` read/search tools, `/logseq:*` commands, tests |
| Step 6 — Phase 1 mutation tools with file queueing | Not started | Step 5 | Safe create/append/update tools, mutation tests |
| Step 7 — Phase 1 acceptance gate | Not started | Step 6 | Phase 1 gate evidence, docs, root validation |
| Step 8 — STOP GATE: explicit approval before Phase 2 | Not started | Step 7 | User approval or deferral record |
| Step 9 — Phase 2 bridge protocol and fake harness | Not started | Step 8 approval | Protocol schema, fake bridge tests, decision record |
| Step 10 — Pi-side bridge server/client service | Not started | Step 9 | Local bridge server lifecycle, status command, tests |
| Step 11 — Logseq plugin bridge client | Not started | Step 10 | Plugin package, manual install docs, fake-host tests |
| Step 12 — Live bridge tools with filesystem fallback | Not started | Step 11 | Current page/block, query, live insert/update tools |
| Step 13 — Phase 2 E2E, hardening, and acceptance closure | Not started | Step 12 | Manual smoke guide, local gate evidence, final docs |

## Phase 0 — Baseline and decisions

# Step 1 — Baseline, spike record, and scope freeze

## Description

Capture the research from the design discussion into durable repository documentation, verify the current repo state, and freeze the milestone scope before adding code.

## Dependencies

None.

## Inputs / files to read

- `AGENTS.md`
- `TESTING.md`
- `README.md`
- `package.json`
- `docs/pi-docs/extensions.md`
- External Logseq source files listed in the reading list.
- Local graph samples under `~/Documents/logseq`.

## Outputs / files to change

- `docs/spikes/logseq-og-codebase-research.md`
- `docs/progress.md` if absent or if milestone status changes.

## Decision context

The design discussion established that Logseq classic 0.10.15 uses Markdown files in `~/Documents/logseq`, caches DataScript under `~/.logseq/graphs`, and exposes live APIs through the Logseq plugin system. The implementation should not rely on transient cache internals.

## Recommendation

Write a concise spike record that summarizes Logseq’s file graph, parser, plugin API, dotdir, and the Phase 1/Phase 2 architecture boundary. Treat this as the source of truth for later agents instead of requiring every executor to reclone Logseq.

## Execution steps

1. Inspect `jj status --no-pager` and record unrelated working-copy changes in `docs/progress.md`.
2. Summarize installed Logseq facts:
   - app version `0.10.15`;
   - graph root `~/Documents/logseq`;
   - app dotdir `~/.logseq`;
   - plugin root `~/.logseq/plugins`;
   - cache root `~/.logseq/graphs`.
3. Summarize relevant Logseq source paths and APIs.
4. Record Phase 1 and Phase 2 scope boundaries.
5. Add open decisions for Phase 2 protocol/packaging.

## Acceptance criteria

- Spike record exists and is readable without the temp clone.
- `docs/progress.md` exists or is explicitly deemed unchanged.
- No package code is added in this step.
- Validation evidence includes `jj status --no-pager`.

## Stop conditions

- Stop if the installed Logseq version or graph root differs from the design assumptions.
- Stop if repository ownership is ambiguous or if another package already claims Logseq integration.

## Validation evidence

- [ ] `jj status --no-pager` result recorded.
- [ ] Spike document path recorded.
- [ ] No implementation files changed.
- [ ] Any skipped validation explained.

# Step 2 — Create `packages/logseq` skeleton and repository wiring

## Description

Add a new package scaffold for the Logseq Pi extension with strict TypeScript config, package-local tests, and root scripts. Keep the initial runtime inert or minimal until tools are implemented.

## Dependencies

- Step 1 spike record accepted.

## Inputs / files to read

- `package.json`
- `tsconfig.base.json`
- `packages/handoff/package.json`
- `packages/handoff/tsconfig.json`
- `packages/hunkdiff/package.json`
- `packages/hunkdiff/pi-extension/index.ts`
- `packages/hunkdiff/pi-extension/schemas.ts`

## Outputs / files to change

- `packages/logseq/AGENTS.md`
- `packages/logseq/README.md`
- `packages/logseq/package.json`
- `packages/logseq/tsconfig.json`
- `packages/logseq/tsconfig.test.json`
- `packages/logseq/index.ts`
- `packages/logseq/src/types.ts`
- `packages/logseq/src/schemas.ts`
- `packages/logseq/test/schemas.test.ts`
- Root `package.json` scripts and Pi manifest.
- Root `README.md` and `TESTING.md` script listings.

## Decision context

This repo uses workspace packages with package-local `AGENTS.md`, root typecheck/test scripts, and root Pi package manifest entries. Hunkdiff is the closest reference for a tool-heavy extension.

## Recommendation

Create `@oneopane/logseq` as a private package with `pi.extensions: ["./index.ts"]`. Add root scripts `typecheck:logseq`, `typecheck:test:logseq`, and `test:logseq`, then include them in aggregate scripts only after the package compiles.

## Execution steps

1. Create package files using existing package conventions.
2. Define initial strict TypeBox schemas for graph selection and future operations, but do not expose incomplete tools.
3. Register a minimal extension entrypoint that can safely load.
4. Add package-local schema tests.
5. Update root scripts and package manifest.
6. Update root docs with package purpose and validation commands.

## Acceptance criteria

- `bun run typecheck:logseq` passes.
- `bun run typecheck:test:logseq` passes.
- `bun run test:logseq` passes.
- Root `bun run typecheck` and `bun run test` include the new package or a documented deferral explains why not.
- `packages/logseq/AGENTS.md` states Phase 1/Phase 2 boundaries.

## Stop conditions

- Stop if root package manifest changes would duplicate an existing extension surface.
- Stop if package load causes side effects beyond registering commands/tools.
- Stop if TypeScript import resolution requires non-standard config changes that could affect other packages.

## Validation evidence

- [ ] `bun run typecheck:logseq` pass/fail.
- [ ] `bun run typecheck:test:logseq` pass/fail.
- [ ] `bun run test:logseq` pass/fail.
- [ ] Root aggregate validation pass/fail or deferral.
- [ ] `jj status --no-pager` inspected.

## Phase 1 — Filesystem-backed Logseq graph tools

# Step 3 — Graph resolver and path-safety core

## Description

Implement deterministic graph discovery and path-safety primitives for Phase 1. These primitives must ensure all filesystem operations stay inside a selected Logseq graph root.

## Dependencies

- Step 2 package skeleton.

## Inputs / files to read

- `packages/logseq/src/types.ts`
- `packages/logseq/src/schemas.ts`
- `packages/shared/src/storage/paths.ts`
- `packages/hunkdiff/pi-extension/schemas.ts`
- Logseq external reference: `src/main/frontend/config.cljs`
- Local graph shape: `~/Documents/logseq/pages`, `~/Documents/logseq/journals`, `~/Documents/logseq/logseq`.

## Outputs / files to change

- `packages/logseq/src/graph.ts`
- `packages/logseq/src/paths.ts`
- `packages/logseq/test/graph.test.ts`
- `packages/logseq/test/paths.test.ts`
- `packages/logseq/README.md`

## Decision context

Phase 1 must be safe enough for agents to use by default. Logseq’s graph root contains user notes, assets, and config; tools must not escape via `../`, absolute paths, or symlinks.

## Recommendation

Use Node `fs/promises` and `path` APIs with `realpath`-based containment checks. Accept explicit `graphRoot` first, then default to configured environment/settings, then `~/Documents/logseq` only if it looks like a Logseq graph.

## Execution steps

1. Define `GraphRef` and `ResolvedGraph` types.
2. Implement graph root candidates:
   - explicit `graphRoot` parameter;
   - optional environment variable such as `LOGSEQ_GRAPH_ROOT`;
   - default `~/Documents/logseq` if it contains `pages/`, `journals/`, or `logseq/`.
3. Implement containment-safe path join helpers.
4. Reject paths outside the graph root with clear errors.
5. Add fixture graphs in temp directories for tests.

## Acceptance criteria

- Path traversal attempts fail deterministically.
- Symlink escape tests fail closed where platform support permits.
- Missing graph root errors are clear and actionable.
- `bun run typecheck:logseq` passes.
- `bun run test:logseq` passes.

## Stop conditions

- Stop if symlink containment cannot be made reliable on macOS.
- Stop if default graph discovery could select the wrong directory without user input.

## Validation evidence

- [ ] `bun run typecheck:logseq` pass/fail.
- [ ] `bun run test:logseq` pass/fail.
- [ ] Path traversal fixture results recorded.
- [ ] `jj status --no-pager` inspected.

# Step 4 — Logseq Markdown filename and journal codec

## Description

Implement the Phase 1 file mapping layer: page title to file path, journal date to file path, and basic Markdown block append formatting consistent with classic Logseq.

## Dependencies

- Step 3 graph resolver.

## Inputs / files to read

- `packages/logseq/src/graph.ts`
- `packages/logseq/src/paths.ts`
- External Logseq reference: `deps/graph-parser/src/logseq/graph_parser/util.cljs`
- External Logseq reference: `src/main/frontend/util/fs.cljs`
- External Logseq reference: `src/main/frontend/date.cljs`
- Local samples: `~/Documents/logseq/journals/*.md`, `~/Documents/logseq/pages/*.md`.

## Outputs / files to change

- `packages/logseq/src/filename.ts`
- `packages/logseq/src/journal.ts`
- `packages/logseq/src/markdown.ts`
- `packages/logseq/test/filename.test.ts`
- `packages/logseq/test/journal.test.ts`
- `packages/logseq/test/markdown.test.ts`
- `packages/logseq/README.md`

## Decision context

Logseq file naming has legacy and triple-lowbar formats. Your current graph appears simple, but tools should not corrupt names with slash, underscore, reserved characters, or journals.

## Recommendation

Implement a conservative subset first: existing file resolution by scanning `pages/` and `journals/`; new page creation with triple-lowbar-compatible sanitation; journals default to `yyyy_MM_dd.md`; preserve exact existing file paths when appending.

## Execution steps

1. Implement existing page lookup by frontmatter/title property if needed and by filename scan.
2. Implement title-to-path creation helper with tests for slashes and reserved characters.
3. Implement journal date helper for today and explicit ISO date.
4. Implement append formatting for Logseq blocks using `- ` and tab-indented child lines when structured input is provided.
5. Document supported filename behavior and deferrals.

## Acceptance criteria

- Existing simple pages resolve correctly.
- Journal file paths match classic Logseq `yyyy_MM_dd.md` default.
- New pages are created only under `pages/`.
- Append formatting is stable in snapshots.
- `bun run typecheck:logseq` and `bun run test:logseq` pass.

## Stop conditions

- Stop if filename format detection requires parsing `logseq/config.edn` beyond a small deterministic subset.
- Stop before implementing full mldoc parsing; that is not Phase 1 scope.

## Validation evidence

- [ ] `bun run typecheck:logseq` pass/fail.
- [ ] `bun run test:logseq` pass/fail.
- [ ] Snapshot or fixture output reviewed.
- [ ] Deferrals documented.
- [ ] `jj status --no-pager` inspected.

# Step 5 — Phase 1 read/search tools and commands

## Description

Expose read-only Phase 1 functionality through Pi tools and optional user commands. These tools should let the agent list graphs/pages, read pages/journals, and search Markdown content.

## Dependencies

- Step 3 graph resolver.
- Step 4 filename/journal codec.

## Inputs / files to read

- `packages/logseq/index.ts`
- `packages/logseq/src/schemas.ts`
- `packages/logseq/src/graph.ts`
- `packages/logseq/src/filename.ts`
- `packages/hunkdiff/pi-extension/index.ts`
- `docs/pi-docs/extensions.md`

## Outputs / files to change

- `packages/logseq/src/tools/readTools.ts`
- `packages/logseq/src/tools/format.ts`
- `packages/logseq/src/search.ts`
- `packages/logseq/index.ts`
- `packages/logseq/test/read-tools.test.ts`
- `packages/logseq/test/search.test.ts`
- Optional: `packages/logseq/test/e2e-rules/*.rules.json`
- `packages/logseq/README.md`

## Decision context

Read/search tools are low-risk and prove most value without mutating the graph. They establish tool result shapes before write tools are added.

## Recommendation

Register these first tools:

- `logseq_graph_info`
- `logseq_list_pages`
- `logseq_read_page`
- `logseq_read_journal`
- `logseq_search`

Use compact text output for the model and structured `details` for deterministic tests.

## Execution steps

1. Add strict schemas with `additionalProperties: false`.
2. Add formatter helpers with truncation limits comparable to built-in tools.
3. Implement search using deterministic file scanning, not Logseq cache.
4. Register tools in `index.ts` with clear prompt snippets/guidelines.
5. Optionally add `/logseq:graph` and `/logseq:search` commands for interactive users.
6. Add unit tests and, if useful, a dummy-model JSON smoke.

## Acceptance criteria

- Tools return useful text and structured details.
- Search output is truncated safely and tells the model when truncated.
- Missing page/journal errors are actionable.
- No mutation occurs in this step.
- `bun run typecheck:logseq` and `bun run test:logseq` pass.

## Stop conditions

- Stop if search performance on a realistic graph is unexpectedly poor and needs indexing.
- Stop if tool result volume risks context overflow without truncation.

## Validation evidence

- [ ] `bun run typecheck:logseq` pass/fail.
- [ ] `bun run test:logseq` pass/fail.
- [ ] Manual tool-load check or package-load smoke recorded.
- [ ] `jj status --no-pager` inspected.

# Step 6 — Phase 1 mutation tools with file queueing

## Description

Add narrowly scoped filesystem mutation tools for creating pages and appending to pages/journals. Mutations must be serialized per file and must avoid clobbering user edits.

## Dependencies

- Step 5 read/search tools.

## Inputs / files to read

- `docs/pi-docs/extensions.md` custom tool mutation queue guidance.
- `packages/logseq/src/paths.ts`
- `packages/logseq/src/markdown.ts`
- `packages/logseq/src/filename.ts`
- `packages/logseq/src/journal.ts`
- `packages/hunkdiff/pi-extension/index.ts`

## Outputs / files to change

- `packages/logseq/src/tools/writeTools.ts`
- `packages/logseq/src/fileQueue.ts` or use Pi `withFileMutationQueue` directly.
- `packages/logseq/index.ts`
- `packages/logseq/test/write-tools.test.ts`
- `packages/logseq/README.md`

## Decision context

Filesystem writes should be enough for the agent to capture notes into Logseq. Logseq’s own watcher will re-index changed files when the app is open.

## Recommendation

Register these mutation tools only:

- `logseq_create_page`
- `logseq_append_to_page`
- `logseq_append_to_journal`

Defer arbitrary block update/delete until Phase 2 live bridge or a later filesystem parser milestone.

## Execution steps

1. Implement create/append operations with atomic-ish read/append/write and per-file mutation queueing.
2. Reject writes outside `pages/` and `journals/` unless explicitly designing config writes in a later plan.
3. Preserve existing file content and trailing newline behavior.
4. Add dry-run option if it materially improves safety.
5. Add tests for concurrent appends and exact output.
6. Update prompt guidelines to require reading before destructive ambiguity.

## Acceptance criteria

- Concurrent same-file append tests do not lose content.
- Tools never write outside graph root.
- Existing content is preserved.
- New pages and journals are valid Markdown files Logseq can read.
- `bun run typecheck:logseq` and `bun run test:logseq` pass.

## Stop conditions

- Stop if atomicity cannot be made credible with current helper design.
- Stop if user-facing mutation semantics expand beyond create/append without a new decision record.

## Validation evidence

- [ ] `bun run typecheck:logseq` pass/fail.
- [ ] `bun run test:logseq` pass/fail.
- [ ] Concurrent append test result recorded.
- [ ] Manual fixture diff reviewed.
- [ ] `jj status --no-pager` inspected.

# Step 7 — Phase 1 acceptance gate

## Description

Close Phase 1 by running package and root validation, documenting usage, and creating a gate record that explicitly states whether filesystem-backed Logseq interaction is accepted.

## Dependencies

- Step 6 mutation tools.

## Inputs / files to read

- `packages/logseq/README.md`
- `packages/logseq/AGENTS.md`
- `README.md`
- `TESTING.md`
- `docs/progress.md`
- All `packages/logseq/test/*.test.ts`.

## Outputs / files to change

- `docs/decisions/logseq-phase-1-acceptance.md`
- `docs/progress.md`
- `packages/logseq/README.md`
- Root `README.md` and `TESTING.md` if validation instructions changed.

## Decision context

This is the first gate. The plan requires a stop gate immediately after it. Phase 2 must not begin just because Phase 1 passes.

## Recommendation

Treat Phase 1 as independently shippable. If Phase 1 is useful enough, install/use it before adding bridge complexity.

## Execution steps

1. Run package validation.
2. Run root validation.
3. Run generated artifact guard.
4. Optionally run `bun run test:local-gate` if runtime allows.
5. Document tool list, examples, limitations, and fallback behavior.
6. Write an acceptance decision with evidence and known deferrals.

## Acceptance criteria

- `bun run typecheck` passes or any failures are unrelated and explicitly documented.
- `bun run test` passes or any failures are unrelated and explicitly documented.
- `bash scripts/check-generated-artifacts.sh` passes.
- Phase 1 acceptance decision is created.
- `docs/progress.md` identifies the next state as `STOP GATE before Phase 2`.

## Stop conditions

- Stop if any Phase 1 tool can mutate outside the graph root.
- Stop if root validation fails for related reasons.
- Stop if docs do not make Phase 2 deferral obvious.

## Validation evidence

- [ ] `bun run typecheck` pass/fail.
- [ ] `bun run test` pass/fail.
- [ ] `bash scripts/check-generated-artifacts.sh` pass/fail.
- [ ] `bun run test:local-gate` pass/fail/skipped reason.
- [ ] Phase 1 decision record path.
- [ ] `jj status --no-pager` inspected.

# Step 8 — STOP GATE: explicit approval before Phase 2

## Description

Mandatory pause after the first gate. No Phase 2 files may be created or changed until the user explicitly approves continuing with the live bridge.

## Dependencies

- Step 7 Phase 1 acceptance gate.

## Inputs / files to read

- `docs/decisions/logseq-phase-1-acceptance.md`
- `docs/progress.md`
- `packages/logseq/README.md`

## Outputs / files to change

- `docs/progress.md`
- Optional: `docs/decisions/logseq-phase-2-authorization.md`

## Decision context

Phase 2 introduces a live local server, a Logseq plugin, and an authenticated protocol. That is a larger trust and maintenance surface than Phase 1 filesystem tools.

## Recommendation

Ask the user to choose one of:

1. Stop after Phase 1 and use filesystem tools.
2. Continue to Phase 2 live bridge now.
3. Defer Phase 2 and record open questions.

## Execution steps

1. Present Phase 1 evidence and limitations to the user.
2. Ask for explicit authorization to begin Phase 2.
3. Record the decision in `docs/progress.md` and, if approval is granted, in `docs/decisions/logseq-phase-2-authorization.md`.

## Acceptance criteria

- User approval or deferral is recorded.
- If approval is not granted, no Phase 2 work begins.
- If approval is granted, Step 9 may begin with the recorded authorization.

## Stop conditions

- Always stop here until explicit user approval is received.
- Stop if the user wants Phase 2 scope changed; revise this plan before continuing.

## Validation evidence

- [ ] User decision recorded.
- [ ] `docs/progress.md` updated.
- [ ] No Phase 2 files changed without approval.
- [ ] `jj status --no-pager` inspected.

## Phase 2 — Optional live Logseq bridge

# Step 9 — Phase 2 bridge protocol and fake harness

## Description

Design and test the live bridge protocol before writing the Pi server or Logseq plugin. Use fake clients/servers to prove request/response, events, auth, and failure semantics.

## Dependencies

- Step 8 explicit approval.

## Inputs / files to read

- `docs/decisions/logseq-phase-2-authorization.md`
- `docs/pi-docs/extensions.md`
- External Logseq references: `libs/src/LSPlugin.ts`, `libs/src/LSPlugin.user.ts`, `src/main/logseq/api.cljs`.
- `packages/hunkdiff/pi-extension/cli.ts` for process/error handling style.

## Outputs / files to change

- `docs/decisions/logseq-live-bridge-protocol.md`
- `packages/logseq/src/bridge/protocol.ts`
- `packages/logseq/src/bridge/auth.ts`
- `packages/logseq/test/bridge-protocol.test.ts`
- `packages/logseq/test/bridge-auth.test.ts`

## Decision context

The bridge must expose local live Logseq capabilities without opening an unauthenticated control plane on localhost.

## Recommendation

Use a JSON-RPC-like message envelope over a single localhost WebSocket. Pi should host the server on `127.0.0.1`; the Logseq plugin should connect outbound. Include:

- protocol version;
- request id;
- method;
- params;
- result/error;
- event messages;
- auth token/pairing secret;
- explicit capabilities advertised by the plugin.

Keep HTTP+WebSocket as a rejected/default-deferred alternative because it adds a second local control surface without clear initial value.

## Execution steps

1. Define message schemas and TypeScript types.
2. Define capability names, e.g. `current-context`, `editor-read`, `editor-write`, `datascript-query`.
3. Define auth/token handling and local-only binding assumptions.
4. Define bounded serialization rules for Logseq entities, DataScript query results, errors, and truncation.
5. Build fake server/client tests with no Logseq dependency.
6. Record protocol decision and rejected alternatives.

## Acceptance criteria

- Protocol schemas reject malformed messages.
- Auth tests fail closed.
- Fake request/response and event flow tests pass.
- Protocol decision record exists.
- `bun run typecheck:logseq` and `bun run test:logseq` pass.

## Stop conditions

- Stop if no acceptable auth/pairing model is agreed.
- Stop if protocol scope expands to remote/network sync.

## Validation evidence

- [ ] `bun run typecheck:logseq` pass/fail.
- [ ] `bun run test:logseq` pass/fail.
- [ ] Protocol decision record path.
- [ ] Auth failure tests noted.
- [ ] `jj status --no-pager` inspected.

# Step 10 — Pi-side bridge server/client service

## Description

Implement the Pi extension side of the bridge: local server lifecycle, connection state, request routing, timeouts, and user-facing status.

## Dependencies

- Step 9 protocol and fake harness.

## Inputs / files to read

- `packages/logseq/src/bridge/protocol.ts`
- `packages/logseq/src/bridge/auth.ts`
- `docs/pi-docs/extensions.md`
- `packages/hunkdiff/pi-extension/cli.ts`
- `packages/handoff/index.ts` for command patterns.

## Outputs / files to change

- `packages/logseq/src/bridge/server.ts`
- `packages/logseq/src/bridge/clientRegistry.ts`
- `packages/logseq/src/bridge/request.ts`
- `packages/logseq/src/bridge/status.ts`
- `packages/logseq/index.ts`
- `packages/logseq/test/bridge-server.test.ts`
- `packages/logseq/README.md`

## Decision context

The Pi extension runs inside Pi and can register tools/commands. It should start the bridge only when enabled by config, command, or explicit user action.

## Recommendation

Add commands such as `/logseq:bridge-start`, `/logseq:bridge-stop`, and `/logseq:bridge-status`. Do not automatically bind a port on extension load unless the user has opted in through documented configuration. Bind to `127.0.0.1` only, generate a high-entropy pairing token, and store the token in a user-private Pi-owned state/config location rather than in the Logseq graph.

## Execution steps

1. Implement bridge lifecycle as an internal service.
2. Bind to `127.0.0.1` only.
3. Generate or load a local token from an appropriate user-private location, not the graph.
4. Add connection registry and request timeout handling.
5. Add command surfaces and status rendering.
6. Add tests for lifecycle and timeout behavior.

## Acceptance criteria

- Bridge server starts/stops deterministically in tests.
- Server binds localhost only.
- Requests fail with clear errors when no plugin is connected.
- `bun run typecheck:logseq` and `bun run test:logseq` pass.

## Stop conditions

- Stop if port allocation/token storage policy is unclear.
- Stop if lifecycle hooks create unwanted side effects on Pi startup.

## Validation evidence

- [ ] `bun run typecheck:logseq` pass/fail.
- [ ] `bun run test:logseq` pass/fail.
- [ ] Bridge start/stop tests noted.
- [ ] `jj status --no-pager` inspected.

# Step 11 — Logseq plugin bridge client

## Description

Create the Logseq-side plugin that connects to the Pi bridge and exposes a narrow capability set through official Logseq plugin APIs.

## Dependencies

- Step 10 Pi bridge service.

## Inputs / files to read

- External Logseq references: `libs/src/LSPlugin.ts`, `libs/src/LSPlugin.user.ts`, `src/main/logseq/api.cljs`.
- Logseq plugin docs from `plugins-doc.logseq.com` if internet access is available.
- `packages/logseq/src/bridge/protocol.ts`
- `packages/logseq/README.md`

## Outputs / files to change

- `packages/logseq/logseq-plugin/package.json`
- `packages/logseq/logseq-plugin/README.md`
- `packages/logseq/logseq-plugin/index.html` or selected build entry.
- `packages/logseq/logseq-plugin/src/main.ts` or build-free equivalent.
- `packages/logseq/test/logseq-plugin-protocol.test.ts` where feasible.
- `packages/logseq/README.md`

## Decision context

The plugin is the only approved way to access live Logseq state. It should not be installed or loaded without user knowledge.

## Recommendation

Start with a minimal plugin that connects outbound to the Pi WebSocket bridge, authenticates, advertises capabilities, and supports read-only live methods. Add write methods only after read-only bridge tests pass. Manual install under `~/.logseq/plugins/pi-bridge` is the first packaging target; do not auto-install during Phase 2.

## Execution steps

1. Choose build-free JS or TypeScript bundling and record the choice.
2. Implement plugin connect/reconnect with backoff.
3. Advertise capabilities and Logseq app/plugin metadata.
4. Implement read-only methods using official Logseq plugin APIs:
   - current graph via `logseq.App.getCurrentGraph()`;
   - current page via `logseq.Editor.getCurrentPage()`;
   - current block via `logseq.Editor.getCurrentBlock()`;
   - selected blocks via `logseq.Editor.getSelectedBlocks()`;
   - editing block/content via `logseq.Editor.checkEditing()` and `logseq.Editor.getEditingBlockContent()` where useful;
   - basic DataScript query via `logseq.DB.datascriptQuery()` if enabled.
5. Document manual install under `~/.logseq/plugins/pi-bridge`.

## Acceptance criteria

- Plugin package is self-contained and documented.
- Plugin does not require modifying Logseq app files.
- Fake-host or protocol tests pass where feasible.
- Manual install instructions are clear.
- `bun run typecheck:logseq` and `bun run test:logseq` pass.

## Stop conditions

- Stop if plugin packaging requires unplanned build infrastructure.
- Stop if Logseq plugin API behavior differs from the inspected source enough to require a new spike.

## Validation evidence

- [ ] `bun run typecheck:logseq` pass/fail.
- [ ] `bun run test:logseq` pass/fail.
- [ ] Manual plugin packaging notes recorded.
- [ ] `jj status --no-pager` inspected.

# Step 12 — Live bridge tools with filesystem fallback

## Description

Expose Phase 2 live tools through Pi while preserving Phase 1 fallback. Add live current-context, DataScript query, and controlled editor mutation functionality.

## Dependencies

- Step 11 Logseq plugin client.

## Inputs / files to read

- `packages/logseq/src/tools/readTools.ts`
- `packages/logseq/src/tools/writeTools.ts`
- `packages/logseq/src/bridge/server.ts`
- `packages/logseq/src/bridge/request.ts`
- External Logseq reference: `src/main/logseq/api.cljs`
- External Logseq SDK types: `libs/src/LSPlugin.ts`

## Outputs / files to change

- `packages/logseq/src/tools/liveTools.ts`
- `packages/logseq/src/tools/format.ts`
- `packages/logseq/index.ts`
- `packages/logseq/test/live-tools.test.ts`
- `packages/logseq/README.md`

## Decision context

Live tools provide capabilities filesystem tools cannot: current editor context, precise block UUID operations, and DataScript queries. They must be opt-in and fail gracefully.

## Recommendation

Register these live-aware tools:

- `logseq_bridge_status`
- `logseq_current_context`
- `logseq_datascript_query`
- `logseq_live_insert_block`
- `logseq_live_update_block`

Back mutations with official Logseq editor APIs such as `logseq.Editor.insertBlock()`, `logseq.Editor.appendBlockInPage()`, and `logseq.Editor.updateBlock()`. For mutation tools, require bridge connection and do not silently fallback to filesystem unless the operation is semantically identical.

## Execution steps

1. Implement status and current-context tools first.
2. Add DataScript query with result truncation and clear warnings.
3. Add live insert/update tools through narrow `logseq.Editor` wrappers only.
4. Ensure no live tool hangs when the plugin disconnects.
5. Include `details.source` metadata such as `"live-bridge"` or `"filesystem"` so agents can tell whether data came from live Logseq or Phase 1 fallback.
6. Add fake bridge tests for success, timeout, disconnected, and error cases.
7. Update prompt guidelines to choose filesystem vs live tools correctly.

## Acceptance criteria

- Disconnected bridge produces clear non-fatal tool errors.
- Live read tools pass fake bridge tests.
- Live write tools pass fake bridge tests and require explicit bridge capability.
- DataScript results are truncated safely.
- Phase 1 tools still work without bridge.
- `bun run typecheck:logseq` and `bun run test:logseq` pass.

## Stop conditions

- Stop if live mutation semantics could corrupt blocks or bypass Logseq validation.
- Stop if DataScript query output cannot be bounded safely.

## Validation evidence

- [ ] `bun run typecheck:logseq` pass/fail.
- [ ] `bun run test:logseq` pass/fail.
- [ ] Disconnected bridge test results.
- [ ] Phase 1 fallback smoke result.
- [ ] `jj status --no-pager` inspected.

# Step 13 — Phase 2 E2E, hardening, and acceptance closure

## Description

Close the live bridge milestone with deterministic tests, manual smoke instructions against real Logseq, docs, and final acceptance evidence.

## Dependencies

- Step 12 live tools.

## Inputs / files to read

- `packages/logseq/README.md`
- `packages/logseq/logseq-plugin/README.md`
- `TESTING.md`
- `README.md`
- `scripts/local-test-gate.sh`
- `scripts/check-generated-artifacts.sh`

## Outputs / files to change

- `packages/logseq/docs/manual-smoke.md` or `packages/logseq/README.md` section.
- `docs/decisions/logseq-phase-2-acceptance.md`
- `docs/progress.md`
- Root `README.md`
- `TESTING.md`

## Decision context

The bridge crosses process boundaries and touches a live app. Deterministic fake tests are required, but final acceptance also needs a documented manual smoke against a disposable/test Logseq graph.

## Recommendation

Use fake bridge tests as the default gate and document manual Logseq smoke as opt-in. Do not require real Logseq plugin E2E in `bun run test` unless it is fully deterministic and headless.

## Execution steps

1. Run package validation.
2. Run root validation.
3. Run generated artifact guard.
4. Run `bun run test:local-gate` if not prohibitively slow.
5. Perform manual smoke with a disposable graph only if explicitly approved.
6. Document results and known limitations.
7. Write Phase 2 acceptance decision.

## Acceptance criteria

- `bun run typecheck` passes.
- `bun run test` passes.
- Generated artifact guard passes.
- Local gate passes or skipped reason is recorded.
- Manual smoke guide exists.
- Phase 2 acceptance decision exists.
- Docs explain how to use Phase 1 without Phase 2.

## Stop conditions

- Stop if manual smoke reveals graph mutation issues.
- Stop if bridge leaves background listeners/ports running after stop.
- Stop if root validation fails for related reasons.

## Validation evidence

- [ ] `bun run typecheck` pass/fail.
- [ ] `bun run test` pass/fail.
- [ ] `bash scripts/check-generated-artifacts.sh` pass/fail.
- [ ] `bun run test:local-gate` pass/fail/skipped reason.
- [ ] Manual smoke pass/fail/skipped reason.
- [ ] Phase 2 decision record path.
- [ ] `jj status --no-pager` inspected.

## Ralph workflow metadata

### Suggested workflow config

- `mode: research-plan-execute`
- Approval policy: require user approval before Step 8 completion and before any Phase 2 objective begins.
- Fresh-session expectation: execute each objective in a fresh session packet containing this plan, repo rules, package context, and the objective seed row.
- Max-iteration guidance: 1-2 objectives per iteration; checkpoint after every phase boundary; mandatory checkpoint at Step 7 and Step 8.
- Validation policy: package-local validation after each objective; root validation at gates.

### Objective/context seed

| Objective ID | Order-1 files/ranges | Order-2 files | Validation | Stop conditions |
|---|---|---|---|---|
| step-1-baseline-spike | `AGENTS.md`, `TESTING.md`, `README.md`, `docs/plans/logseq-extension-implementation-plan.md` | External Logseq refs listed in plan; `package.json` | `jj status --no-pager`; docs-only review | Installed Logseq facts differ; target repo/package ownership ambiguous |
| step-2-package-skeleton | `package.json`, `tsconfig.base.json`, `packages/handoff/package.json`, `packages/hunkdiff/package.json` | `packages/handoff/index.ts`, `packages/hunkdiff/pi-extension/index.ts` | `bun run typecheck:logseq`; `bun run typecheck:test:logseq`; `bun run test:logseq` | Root manifest conflict; side effects on extension load |
| step-3-graph-resolver | `packages/logseq/src/types.ts`, `packages/logseq/src/schemas.ts`, `packages/shared/src/storage/paths.ts` | `packages/hunkdiff/pi-extension/schemas.ts`; external `frontend.config.cljs` | `bun run typecheck:logseq`; `bun run test:logseq` | Path containment cannot fail closed; graph discovery ambiguous |
| step-4-markdown-codec | `packages/logseq/src/graph.ts`, `packages/logseq/src/paths.ts` | External `graph_parser/util.cljs`, `frontend.util.fs.cljs`, `frontend.date.cljs`; local graph samples | `bun run typecheck:logseq`; `bun run test:logseq` | Full mldoc parsing becomes necessary; filename config requires new parser scope |
| step-5-read-search-tools | `packages/logseq/index.ts`, `packages/logseq/src/schemas.ts`, `packages/hunkdiff/pi-extension/index.ts` | `docs/pi-docs/extensions.md`; read/search fixtures | `bun run typecheck:logseq`; `bun run test:logseq` | Output volume unsafe; search needs indexing |
| step-6-mutation-tools | `docs/pi-docs/extensions.md`, `packages/logseq/src/paths.ts`, `packages/logseq/src/markdown.ts` | `packages/hunkdiff/pi-extension/index.ts`; write fixtures | `bun run typecheck:logseq`; `bun run test:logseq` | Mutation scope expands; file queueing/atomicity not credible |
| step-7-phase-one-gate | `packages/logseq/README.md`, `packages/logseq/AGENTS.md`, `README.md`, `TESTING.md` | All `packages/logseq/test/*.test.ts` | `bun run typecheck`; `bun run test`; `bash scripts/check-generated-artifacts.sh`; optional `bun run test:local-gate` | Related validation failure; docs do not show Phase 2 deferral |
| step-8-stop-gate | `docs/decisions/logseq-phase-1-acceptance.md`, `docs/progress.md`, `packages/logseq/README.md` | This plan | Manual user approval check | Always stop without explicit approval |
| step-9-bridge-protocol | `docs/decisions/logseq-phase-2-authorization.md`, `docs/pi-docs/extensions.md` | External `LSPlugin.ts`, `LSPlugin.user.ts`, `api.cljs` | `bun run typecheck:logseq`; `bun run test:logseq` | Auth model unclear; scope expands to remote sync |
| step-10-pi-bridge-server | `packages/logseq/src/bridge/protocol.ts`, `packages/logseq/src/bridge/auth.ts`, `packages/handoff/index.ts` | `packages/hunkdiff/pi-extension/cli.ts`; Pi docs | `bun run typecheck:logseq`; `bun run test:logseq` | Port/token policy unclear; unwanted startup side effects |
| step-11-logseq-plugin-client | `packages/logseq/src/bridge/protocol.ts`, `packages/logseq/README.md` | External Logseq plugin SDK refs; plugin docs | `bun run typecheck:logseq`; `bun run test:logseq` | Plugin packaging requires unplanned infrastructure; API differs materially |
| step-12-live-tools | `packages/logseq/src/tools/readTools.ts`, `packages/logseq/src/tools/writeTools.ts`, `packages/logseq/src/bridge/server.ts` | External `api.cljs`, `LSPlugin.ts` | `bun run typecheck:logseq`; `bun run test:logseq` | Live writes unsafe; DataScript output unbounded |
| step-13-final-e2e-docs | `packages/logseq/README.md`, `packages/logseq/logseq-plugin/README.md`, `TESTING.md`, `README.md` | `scripts/local-test-gate.sh`, `scripts/check-generated-artifacts.sh` | `bun run typecheck`; `bun run test`; `bash scripts/check-generated-artifacts.sh`; optional `bun run test:local-gate` | Manual smoke mutation issue; bridge leaks background server/listener |

## Suggested implementation order summary

1. Preserve the current design knowledge in a spike record.
2. Add the `packages/logseq` scaffold and test wiring.
3. Build safe graph/path primitives.
4. Build filename, journal, and Markdown append helpers.
5. Add read/search tools.
6. Add create/append mutation tools.
7. Gate Phase 1 with root validation and a decision record.
8. Stop for explicit user approval.
9. Only after approval, design/test the live bridge protocol.
10. Add Pi-side bridge lifecycle.
11. Add the Logseq plugin client.
12. Add live tools with filesystem fallback.
13. Close with deterministic validation, manual smoke docs, and acceptance records.

## Agent prompt for phased execution

Use this prompt when starting execution:

```md
Implement the Logseq Pi extension plan in `docs/plans/logseq-extension-implementation-plan.md`. Start at Step 1 only. Read `AGENTS.md`, `TESTING.md`, and the plan before editing. Execute steps in order, run each step's validation, update `docs/progress.md` when status/risk/gate state changes, and inspect `jj status --no-pager` after each step. Do not commit. Do not proceed past Step 8 without explicit user approval. Stop and report if validation fails or if a stop condition is reached.
```

## Non-goals

- Reimplement Logseq’s mldoc parser in TypeScript.
- Modify Logseq app source or ship a Logseq fork.
- Edit DataScript transit cache, IndexedDB, or Electron app support cache.
- Support Logseq DB/beta variants in this milestone.
- Provide remote/network Logseq control.
- Implement full block tree structural editing in Phase 1.
- Require real model credentials for tests.
- Automatically install or trust a Logseq plugin without user action.

## Risks and gates

| Risk/Gate | Impact | Mitigation | Gate |
|---|---|---|---|
| Graph path escape | Could mutate files outside Logseq graph | `realpath` containment checks and traversal tests | Step 3 |
| Filename mismatch | New pages may not map to Logseq titles | Existing file scan first; conservative triple-lowbar helper; docs deferrals | Step 4 |
| Lost updates during append | User notes could be overwritten | Per-file mutation queue, read/append/write tests | Step 6 |
| Phase 1 insufficient value | Bridge complexity may be unnecessary | Treat Phase 1 as shippable and stop after gate | Step 7/8 |
| Unauthorized local bridge access | Local malicious process could control Logseq | Bind `127.0.0.1` only; require high-entropy pairing token; advertise capabilities after auth | Step 9/10 |
| Plugin packaging drift | Manual install may break | Keep plugin minimal and document exact supported version | Step 11 |
| Live write corruption | Incorrect block operations may damage graph state | Use narrow official `logseq.Editor` wrappers only; fake tests; manual disposable graph smoke | Step 12/13 |
| Plugin sandbox/network mismatch | Real Logseq plugin may restrict or behave unexpectedly with localhost WebSocket | Prove with minimal manual smoke before live tool expansion; keep filesystem fallback | Step 11/13 |
| DataScript result volume/shape | Query results may be huge or contain non-JSON-friendly values | Bounded serialization, truncation, fake tests with representative nested values | Step 9/12 |
| Root validation instability | Existing unrelated changes may obscure failures | Record unrelated `jj status`; use package-local validation first | Every step |

## Acceptance matrix

| Requirement | Evidence | Status |
|---|---|---:|
| Plan starts with required YAML frontmatter | This file frontmatter | Complete |
| Body begins with assumptions/prerequisites framing | Opening paragraph | Complete |
| Before-starting reading list included | `## Before starting` | Complete |
| Architectural/product claim stated | `## Architectural/product claim` | Complete |
| Agent execution rules included | `## Agent execution rules` | Complete |
| Ground rule for every step included | `## Ground rule for every step` | Complete |
| Confirmed decisions included | `## Confirmed implementation decisions` | Complete |
| Forbidden shortcuts included | `## Forbidden shortcuts` | Complete |
| Resumable checklist table included | `## Step checklist` | Complete |
| Steps grouped under phase headings | Phase 0, Phase 1, Phase 2 | Complete |
| Numbered steps use required structure | Steps 1-13 | Complete |
| Concrete files/modules named per step | Each step inputs/outputs | Complete |
| Validation expectations included | Acceptance criteria and validation evidence | Complete |
| Ralph workflow metadata included | `## Ralph workflow metadata` | Complete |
| Stop gate after first gate | Step 8 after Step 7 Phase 1 gate | Complete |
| Suggested implementation order summary included | `## Suggested implementation order summary` | Complete |
| Agent prompt included | `## Agent prompt for phased execution` | Complete |
| Non-goals included | `## Non-goals` | Complete |
| Risks and gates table included | `## Risks and gates` | Complete |
