# Bash tool usage analysis

Generated: 2026-06-24

## Scope and method

- Scanned Pi JSONL session logs under `~/.pi/agent/sessions/`.
- Session files found: 1,552.
- Session files scanned: 1,551.
- Active analysis session excluded to avoid self-counting: `~/.pi/agent/sessions/--Users-oneopane-Documents-code-pi-extensions--/2026-06-24T08-17-29-844Z_019ef8b4-a8f4-7fb6-9d31-d14061468c22.jsonl`.
- Bash tool calls found: 65,513.
- Tool results linked by `toolCallId`: 65,461.
- JSON parse errors: 0.

The extractor only used assistant `toolCall` entries with `name: "bash"`, and linked later `toolResult` entries when available. Commands below are summarized and home paths are scrubbed. Long command bodies, here-doc contents, and private literals are intentionally not dumped.

Classification is heuristic. Pipelines such as `jj status | rg ...` can reasonably belong to more than one usage family; the tables below assign one primary family and separately track cross-cutting shell features.

## High-level usage families

| Usage family | Calls | Share | Error results | Typical commands |
|---|---:|---:|---:|---|
| Validation/build/test/format | 21,737 | 33.2% | 20.4% | `bun run typecheck`, `bun test`, `zig build test`, `swift test`, `xcodebuild`, `uv run pytest`, format/lint commands |
| Text search | 19,109 | 29.2% | 8.5% | `rg -n ...`, `grep ...`, search piped to `head` |
| VCS and GitHub | 10,919 | 16.7% | 1.9% | `jj status`, `jj diff --stat`, `jj commit -m ...`, `git status --short`, `gh ...` |
| File discovery and metadata | 5,673 | 8.7% | 2.3% | `ls -la`, `find ... -type f`, `pwd`, `tree`, `stat`, `du` |
| Specialized/other CLIs | 2,170 | 3.3% | 13.6% | `pilotty`, `luac`, project-specific `zero`, direct scripts |
| File content inspection | 1,744 | 2.7% | 2.7% | `cat package.json \| jq ...`, `head`, `tail`, `nl`, `wc`, `sed` |
| Ad-hoc scripting / JSON and log analysis | 1,678 | 2.6% | 8.0% | `python3 - <<'PY'`, `node - <<'NODE'`, `ruby -e`, `jq`, JSONL reducers |
| Run dev server or program | 1,187 | 1.8% | 16.6% | `bun run verify:*`, `bun run selftest`, canary/dev server scripts |
| Process/env/system inspection | 597 | 0.9% | 8.0% | `lsof -iTCP:<port>`, `date`, `sleep`, `zig env`, `command -v` |
| File mutation and scaffolding | 531 | 0.8% | 4.0% | `mkdir -p`, `rm`, `mv`, `chmod`, bulk shell moves |
| Dependency/package management | 129 | 0.2% | 7.0% | `bun install`, `bun add`, `uv lock`, `uv sync`, `npm ci` |
| Network/API smoke | 39 | 0.1% | 0.0% | `curl`/`fetch` against local services |

## Most frequent exact commands

| Count | Command |
|---:|---|
| 1,773 | `jj status` |
| 921 | `bun run ios:test:unit` |
| 698 | `jj status --no-pager` |
| 334 | `jj diff --stat` |
| 317 | `bun run server:test:api` |
| 291 | `bun run typecheck` |
| 278 | `zig build test` |
| 188 | `bun run macos:test:unit` |
| 167 | `ls -la` |
| 141 | `bun run server:test:fast` |
| 134 | `jj status && jj diff --stat` |
| 134 | `bun run test` |
| 133 | `bun run typecheck && bun run test` |
| 119 | `ls -F src/runtime/src/runner/ActionRunner.zig` |
| 110 | `git status --short` |
| 104 | `TEST_CHANGED_DRY_RUN=1 bun run test:changed` |
| 103 | `zig build lint` |
| 102 | `bun run test:changed` |
| 91 | `bun run --cwd apps/tui test` |
| 85 | `bun run server:test:golden` |

Exact-command counts understate repeated patterns that contain variable queries, paths, commit messages, or generated temp directories. Frequent normalized shapes included:

- `rg -n "<query>" src/<path>`: 1,403.
- `rg -n "<query>" src/<path> | head -n <n>`: 632.
- `jj commit -m "<message>"`: 374.
- `find src/<path> -maxdepth <n> -type f | sort`: 198.
- `cd src/<path> && zig build test`: 236.
- `cd src/<path> && zig build module`: 173.
- `zig fmt src/<path>`: 163.
- `bun test apps/<path>`: 115.

## Cross-cutting shell patterns

| Feature | Calls | Share | Implication |
|---|---:|---:|---|
| Pipelines | 28,973 | 44.2% | AXI tools need built-in filtering/sorting/limiting, not just raw command execution. |
| Multi-step shell chains | 24,637 | 37.6% | Agents often use `cd`, validation, status checks, and cleanup in one command. AXI tools should expose common workflows atomically. |
| Package scripts | 7,765 | 11.9% | `package.json` script discovery and safe script execution would remove many shell calls. |
| Absolute/home paths | 4,479 | 6.8% | AXI tools should normalize/scrub paths and enforce safe roots. |
| Structured-data scripts | 4,244 | 6.5% | Many Python/Node here-docs exist only to parse JSON/YAML/JSONL. |
| Here-docs | 3,464 | 5.3% | Agents use bash as an inline scripting substrate. |
| Redirect writes/log captures | 2,636 | 4.0% | Validation commands often redirect to temp logs to bound output. |
| Timing/sleep/timeouts | 937 | 1.4% | Dev-server and long test workflows need explicit timeout/status handling. |
| Bulk path operations | 325 | 0.5% | Safer dry-run file-operation tools could replace some `find -exec`/`xargs` usage. |

## Current repo subset

For sessions whose cwd was `~/Documents/code/pi-extensions`, the extractor found 3,121 bash calls:

| Usage family | Calls |
|---|---:|
| Validation/build/test/format | 1,406 |
| Text search | 539 |
| VCS and GitHub | 504 |
| File discovery and metadata | 375 |
| File content inspection | 92 |
| Ad-hoc scripting / JSON and log analysis | 80 |
| Specialized/other CLIs | 56 |
| File mutation and scaffolding | 25 |
| Process/env/system inspection | 19 |
| Dependency/package management | 16 |
| Run dev server or program | 9 |

Most frequent exact commands in this repo subset:

| Count | Command |
|---:|---|
| 36 | `bun run typecheck:pam` |
| 26 | `jj status --no-pager` |
| 26 | `jj status 2>/dev/null || git status --short` |
| 22 | `bun run typecheck:obsidian-axi` |
| 19 | `bun run typecheck:shared` |
| 19 | `bun run typecheck:logseq && bun run typecheck:test:logseq && bun run test:logseq` |
| 16 | `bun run typecheck` |
| 16 | `bun run test:pam` |
| 15 | `bun run typecheck:logseq` |
| 13 | `bun run typecheck:test:pam` |
| 12 | `bun run typecheck:pam && bun run typecheck:test:pam` |
| 12 | `bun run test:logseq` |
| 11 | `bun run typecheck:prompt-workbench` |
| 11 | `git status --short` |
| 11 | `bun run test:prompt-workbench` |

## Typical usage patterns

### 1. Repository search and narrowing

Agents repeatedly run ripgrep with line numbers, multiple paths, globs, and `head` to keep output bounded:

- `rg -n "<symbol>" src packages docs`
- `rg -n "<regex>" <path> | head -n 50`
- `rg --files | rg "<path-fragment>"`
- `jj status --no-pager | rg "<generated-path>" || true`

AXI lesson: search tools should support scoped paths, literal/regex mode, globs, counts, bounded rows, and summaries. This is covered by `fs_search` for both content and path discovery.

### 2. Validation and failure triage

Validation is the largest category and the most error-prone high-volume category. Agents run package scripts, language-specific test commands, chained typecheck+test gates, and targeted test files:

- `bun run typecheck && bun run test`
- `bun test <test-files>`
- `zig build test`, `zig build lint`, `zig test <file>`
- `uv run pytest -q`
- `cd <package> && swift test`
- commands with env vars, long timeouts, and redirected temp logs

AXI lesson: a validation AXI should discover scripts, run selected checks with standard timeouts, capture full logs out-of-band, return concise failure summaries, and support rerun-last / targeted-test workflows.

### 3. VCS status and diff review

`jj` dominates VCS usage, with `git` as a fallback. Common patterns are status dashboards, diff stats, summaries, and commits:

- `jj status`
- `jj status --no-pager && jj diff --stat --no-pager`
- `jj diff --summary`
- `jj commit -m "<message>"`
- `git status --short`

AXI lesson: `jujutsu_axi` is well justified. Remaining gaps are Git/GitHub parity, richer diff summarization, and guardrails around commits/splits/shared paths.

### 4. File inventory and metadata

Agents use shell commands to quickly understand repository layout and generated artifacts:

- `pwd && ls -la`
- `find <path> -maxdepth <n> -type f | sort`
- `ls -R`, `tree`, `stat`, `du`
- `wc -l`, `find ... | wc -l`

AXI lesson: a bounded file-inventory AXI could replace many `find`/`ls`/`tree` calls with safe root checks, ignored-directory handling, extension filters, and summarized counts.

### 5. Content inspection and structured file queries

Even with a native `read` tool, bash is used for content snippets and structured metadata:

- `cat package.json | jq '.scripts'`
- `head -80`, `tail -120`, `nl -ba ... | sed -n ...`
- `python3 -m json.tool`, `ruby -e 'require "yaml"; ...'`

AXI lesson: file reads are covered, but there is room for JSON/YAML/package-manifest query helpers and bounded log-tail helpers.

### 6. Ad-hoc scripting over logs and data

Agents use Python/Node/Ruby here-docs for tasks that are too structured for `rg` but too small to deserve a committed script:

- JSONL scanning and aggregation.
- Package manifest inspection across workspaces.
- TypeScript AST checks through `node` + `typescript`.
- YAML validation.
- Report generation from local logs.

AXI lesson: a generic JSONL/session-log analytics AXI would directly support this analysis use case and reduce large here-doc commands. The existing `packages/session-transcript` package is a natural place to consider this capability.

### 7. Process, port, and local service checks

Agents inspect local dev-server state and sometimes wait for processes:

- `lsof -nP -iTCP:<port> -sTCP:LISTEN || true`
- `sleep <n>`
- `date`, `command -v`, `zig env`
- `curl -sf --max-time 3 http://127.0.0.1:<port>/health`

AXI lesson: a small process/port AXI plus HTTP smoke AXI could provide safer, redacted, timeout-aware status checks.

### 8. File mutation and scaffolding

Most code edits use native `edit`/`write`, but bash still handles bulk filesystem operations:

- `mkdir -p <dir>`
- `rm -f` / `rm -rf <generated-path>`
- `mv`/`cp`/`chmod`
- shell scripts that move many files at once

AXI lesson: keep native `edit`/`write` as the default. If adding file-operation AXI support, make it dry-run-first, path-bounded, and explicit about destructive actions.

### 9. Dependency management

Dependency commands are low frequency but important when they happen:

- `bun install`
- `bun add ...`
- `uv lock`, `uv sync --all-packages`
- `npm ci --omit=dev`

AXI lesson: lower priority than validation/search/VCS, but package-manager AXI support could standardize lockfile changes and warnings.

## AXI extension candidates

### Highest priority

1. **Validation / test runner AXI**
   - Replaces many `bun`, `zig`, `swift`, `pytest`, `xcodebuild`, lint, and format commands.
   - Should discover package scripts, support common repo profiles, apply standard timeouts, store full logs outside chat, and summarize failures.
   - Strong signal: largest family, high error rate, frequent reruns.

2. **Filesystem AXI**
   - `fs_search`, `fs_inventory`, and `fs_inspect` are justified by search, path discovery, layout, metadata, and snippet-inspection volume.
   - Useful next features: result clustering by file, counts-only search mode, richer structured manifest queries, and direct handoff to read/edit-style context.

3. **VCS AXI expansion**
   - `jujutsu_axi` is justified by `jj` volume.
   - Useful next features: compact status+diff dashboard, safe commit/split workflows, Git fallback/parity, and GitHub read-only queries.

4. **File inventory AXI**
   - Replaces `find`, `ls`, `tree`, `pwd`, `stat`, `du`, and `wc` layout probes.
   - Should be bounded, ignore common generated/vendor dirs by default, and return counts plus representative paths.

5. **Session-log / JSONL analytics AXI**
   - Directly addresses this task class.
   - Should query Pi sessions by cwd/date/tool/model, extract tool calls/results, compute counts/error rates, and produce redacted summaries.

### Medium priority

6. **Package manifest / workspace script AXI**
   - Query `package.json` scripts/dependencies across monorepos without `cat | jq` or custom Python.
   - Could feed the validation AXI.

7. **Process/port/dev-server AXI**
   - Replaces `lsof`, `sleep`, port checks, and dev-server status scripts.
   - Should support wait-for-port and bounded log snapshots.

8. **HTTP smoke AXI**
   - Replaces ad-hoc `curl` for local API checks.
   - Should redact headers/bodies, enforce timeouts, and return status/body snippets.

9. **Guarded bulk file-ops AXI**
   - Replaces `mkdir`, `rm`, `mv`, `cp`, `chmod` when native `edit`/`write` is not enough.
   - Must be dry-run-first for destructive operations.

### Lower priority

10. **Dependency manager AXI**
    - Lower volume, but useful for `bun install`, `bun add`, `uv lock`, `uv sync`, and lockfile summaries.

11. **Project-specific CLI AXIs**
    - `pilotty`, `zero`, `luac`, and app-specific smoke scripts appear often in some projects, but they should probably be extension/project-specific rather than generic Pi core tools.

## Design guidance from bash usage

- Prefer AXI tools that return structured, bounded summaries instead of raw terminal output.
- Preserve shell composability in tool design: filtering, path scoping, sorting, limits, and summaries are used constantly.
- Make common multi-step workflows atomic where possible: status+diff, typecheck+test, start+wait+smoke+stop.
- Keep full logs out of chat by default, but make them retrievable by path or id.
- Include safe-root/path validation and path scrubbing; absolute paths appear regularly.
- Default to dry runs or explicit confirmation for destructive file operations and commits.
