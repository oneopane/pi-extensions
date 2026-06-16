# Decision: direct graph supersedes live bridge

Status: accepted and superseding.

The Logseq extension direction is direct graph filesystem access. The previous live bridge/plugin approach remains removed and must not be reintroduced by default.

## Decision

Use classic/OG Logseq graph files as the only package integration boundary:

- resolve a graph root from explicit input, environment, or the default local graph;
- discover `pages/`, `journals/`, and `logseq/config.edn` directly;
- expose `logseq_*` tools that read, query, create, append, or conservatively mutate graph files;
- keep all path handling fail-closed and graph-contained.

## Rationale

Direct graph access is deterministic, testable, and works without requiring Logseq to be running. It avoids coupling Pi to Logseq internals such as app process state, plugin IPC, transit files, IndexedDB, or Electron support caches.

## Consequences

- Do not add bridge/plugin code, app injection, or cache mutation back to `packages/logseq` unless a future explicit decision supersedes this one.
- Improve compatibility through documented fixtures, parser goldens, and direct graph tests instead of live app behavior.
- Treat parser coverage as additive and conservative rather than full mldoc compatibility.
