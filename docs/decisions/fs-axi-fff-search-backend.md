# Decision: use FFF 0.9.6 as fs-axi's default non-hidden content backend

**Date:** 2026-07-10  
**Status:** accepted — user-approved public contract change

## Context

`fs_search({ mode: "content" })` currently defaults to searching hidden files (`includeHidden ?? true`) through `rg --hidden`. FFF cannot index hidden paths, but the user explicitly approved changing the public default to `includeHidden:false` on 2026-07-10 so FFF can be primary for ordinary content requests. Explicit `includeHidden:true` remains a deterministic exact `rg`/TypeScript fallback.

An isolated Bun 1.3.12/macOS arm64 probe installed the pinned stable SDK `@ff-labs/fff-node@0.9.6` from FFF tag `v0.9.6` (`8ab96838fbaf4495ae87e3e6b82344b720695ae0`). Its native binary loaded successfully.

## Decision

Add `@ff-labs/fff-node@0.9.6` as the fs-axi runtime dependency and make it the primary backend for supported content requests with `includeHidden` omitted or `false`.

FFF 0.9.6 excludes hidden paths from its index and exposes no public include-hidden initialization or grep option. A fixture showed that `.hidden/secret.txt` is omitted. The new default therefore excludes hidden paths; explicit `includeHidden:true` must bypass FFF and retain the existing exact `rg`/TypeScript implementation. FFF also omits `node_modules`, so `includeGenerated:true` requires fallback.

The public-default change is deliberate and documented. A hybrid `rg --hidden` pass on every default request was rejected because it would defeat the goal of replacing repeated `rg` subprocesses with an index-backed primary backend.

## Consequences

- Existing synchronous `runFsSearch()` and Obsidian's direct consumer remain unchanged, including their current hidden-file behavior.
- fs-axi's tool schema/docs/default must state `includeHidden:false`; explicit true is supported via fallback and must disclose its engine/reason.
- Production FFF lifecycle, cursor, fallback, and native tests may now proceed through the remaining plan phases.
- A future FFF include-hidden capability can be evaluated separately; it does not change this approved default.

## Findings retained for a future proposal

- Use `@ff-labs/fff-node` pinned exactly to `0.9.6`, never a wildcard, if the blocker is removed.
- `waitForIndexReady()` is the required readiness primitive; `destroy()` is idempotent at the SDK layer.
- Case-insensitive uppercase queries cannot be expressed through FFF smart-case and need fallback.
- FFF path constraints cannot safely represent scoped paths containing spaces.
- Grep cursor pagination is file-based and page size is a soft match cap; a lifecycle manager would need to store current-page overflow before the native cursor to preserve `limit`.
- FFF page totals are page-local and must be represented as lower bounds.

See `docs/spikes/fs-axi-fff-compatibility.md` for commands and complete fixture evidence.
