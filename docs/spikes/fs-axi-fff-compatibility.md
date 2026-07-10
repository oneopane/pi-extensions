# FFF fs-axi compatibility spike

**Date:** 2026-07-10  
**Status:** Phase 0 compatibility decision accepted; proceed with the approved non-hidden default

## Selected release and environment

- Upstream: [`dmtrKovalenko/fff`](https://github.com/dmtrKovalenko/fff)
- Stable tag: `v0.9.6`
- Tag commit: `8ab96838fbaf4495ae87e3e6b82344b720695ae0`
- SDK: `@ff-labs/fff-node@0.9.6` (MIT)
- Runtime probe: Bun `1.3.12`, Node `v26.0.0`, macOS arm64
- Native binary package resolved: `@ff-labs/fff-bin-darwin-arm64@0.9.6`

The isolated temporary package at `/tmp/fs-axi-fff-probe` installed the exact SDK and successfully ran:

```sh
bun -e 'import { FileFinder } from "@ff-labs/fff-node"; console.log({available: FileFinder.isAvailable()}); FileFinder.ensureLoaded(); console.log("loaded")'
```

It printed `available: true` and `loaded`. No dependency or cache was added to this repository.

## Reproducible probes

The temporary `probe.ts` fixture created mixed-case content, regex metacharacters, scoped files, a directory containing a space, Markdown, `.gitignore`, `node_modules`, and multi-match files. It created `FileFinder` with `{ basePath, aiMode: true }`, awaited `waitForIndexReady(15_000)`, ran `grep`, and called `destroy()`.

Observed SDK behavior:

| Current fs-axi request/feature | FFF 0.9.6 finding | Viable mapping |
|---|---|---|
| Native availability/lifecycle | Loadable under Bun; `waitForIndexReady` completed; `destroy()` set `isDestroyed` | yes |
| Lowercase literal, default insensitive behavior | `grep("needle", { smartCase: true })` matched `needle`, `Needle`, and `NEEDLE` | yes only for all-lowercase requests |
| Explicit case-sensitive literal | `smartCase: false` matched only exact case | yes |
| Case-insensitive uppercase literal | Both `smartCase: true` and `false` matched uppercase exactly; neither matched other cases | **fallback required** |
| Regex/context | Regex and native before/after context APIs are present | likely, subject to adapter tests |
| Safe scope without spaces | Inline query `src/ needle` constrained to `src/` | yes after validated translation |
| Scope with spaces | `src/space dir/ needle` returned no matches | **fallback required** |
| `fileGlob` | Inline `*.md needle` constrained files as expected | likely, subject to adapter tests |
| Generated exclusions | `dist` was indexed despite `.gitignore`; query constraints can exclude it | likely for `includeGenerated:false` |
| `includeGenerated:true` | `node_modules` was never indexed | **fallback required** |
| Literal query with spaces/metacharacters | `needle space` and `[x] + (y)` matched literal fixture lines | appears compatible |
| FFF native ordering | Files were returned in FFF native order, source-line order within a file | accepted only if documented |
| Pagination | `pageSize:2` returned 3 matches when the second file had two lines; cursor resumes at the next **file**, not next match | requires manager-side buffered remainder; direct mapping violates `limit` |
| Exact total | `GrepResult.totalMatched === items.length` is page-local | lower-bound only; exact total unavailable without consuming all pages |
| Watcher | `getScanProgress()` reported `isWatcherReady:true` after ready | native post-edit visibility still unproven |

A second temporary fixture proved the blocker:

```text
root/
  a.txt
  .hidden/secret.txt
  dist/artifact.txt
  node_modules/pkg/dep.txt
  .gitignore
```

With the same default `FileFinder.create` options, `grep("needle")` returned `a.txt` and `dist/artifact.txt`, but did **not** return `.hidden/secret.txt` or `node_modules/pkg/dep.txt`. `grep(".hidden/ needle")` returned no matches. The public FFF `InitOptions` at this release has no include-hidden option.

## Compatibility decision

Current shared fs-axi defaults `includeHidden` to `true` for content search and passes `--hidden` to `rg`, while FFF cannot index hidden paths. On 2026-07-10 the user explicitly approved changing the fs-axi tool's public content-search default to `includeHidden:false` so FFF can be primary.

The implementation must use the current exact `rg`/TypeScript path when `includeHidden:true` is explicitly requested and disclose the fallback. The shared direct `runFsSearch()` contract and Obsidian remain unchanged. A hybrid `rg --hidden` pass on every default request is rejected because it retains repeated subprocess work and does not satisfy the index-backed-primary goal.

## Other implementation requirements if revisited

- Create/recreate exactly one finder per canonical root, use `waitForIndexReady` with a bounded tool-call timeout, and destroy it on session shutdown/root changes.
- Use `smartCase:true` only for lowercase case-insensitive requests; fallback uppercase case-insensitive literal/regex calls.
- Never put unchecked user paths into FFF's inline constraint language; fallback scopes containing spaces.
- Preserve `limit` with a manager-side cursor record that buffers the current FFF file's overflow matches before using the native next-file cursor.
- Mark totals lower-bound and preserve exact `rg`/fallback totals.
- Keep FFF unavailable for `includeGenerated:true`; no persistent frecency/history DB paths.

## Repeated-search benchmark

Run from isolated `/tmp/fs-axi-fff-probe` with Bun `1.3.12` on macOS arm64. The script created 600 TypeScript files with one `searchneedle` match each, awaited `waitForIndexReady(15_000)`, measured one FFF first query, then 25 alternating FFF and `rg --json --fixed-strings --ignore-case` searches. It removed the fixture in `finally`.

| Measure | FFF 0.9.6 | rg |
|---|---:|---:|
| Finder create | 13.5 ms | — |
| Initial scan/index ready | 53.9 ms | — |
| First query (50-result page) | 4.9 ms | — |
| 25 warm-query median | 3.4 ms | 17.6 ms |
| 25 warm-query min/max | 2.3–16.2 ms | 11.4–58.8 ms |

This is environment-specific evidence rather than a timing SLA. It demonstrates the intended warm index-reuse benefit for the supported non-hidden request matrix; the retained `rg` path still computes exact corpus totals, whereas the FFF measurement returns a bounded first page.

## Native fixture acceptance

`PI_FS_AXI_FFF_NATIVE=1 bun test packages/fs-axi/test/fff-search-native.test.ts` passed in a clean temporary copy after `bun install --frozen-lockfile` on macOS arm64. The fixture covers native load, `waitForIndexReady`, literal grep with context, two-page continuation, explicit `scanFiles()` post-edit visibility, and `destroy()` teardown. Its repository test is opt-in so unsupported platforms do not fail the default package suite.
