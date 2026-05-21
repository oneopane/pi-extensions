# Logseq OG codebase research

Status: Phase 1 baseline spike  
Date: 2026-06-15

## Local installation facts

- Installed desktop Logseq app: `/Applications/Logseq.app`
- Version: `0.10.15` (`CFBundleShortVersionString`)
- Primary local graph root observed: `/Users/oneopane/Documents/logseq`
- Graph shape observed:
  - `pages/` exists, sample: `pages/contents.md`
  - `journals/` exists, samples: `journals/2026_06_15.md`, `journals/2026_06_14.md`
  - `logseq/` config directory exists, including `.recycle/`
- App dotdir: `/Users/oneopane/.logseq`
- Plugin root: `/Users/oneopane/.logseq/plugins`
- Cache root: `/Users/oneopane/.logseq/graphs`

Do not mutate `~/.logseq/graphs/*.transit`, IndexedDB, Electron application support cache, or Logseq app source. Phase 1 treats Markdown/Org files under the selected graph root as the source of truth and relies on Logseq's file watcher to import changes.

## External source snapshot

A read-only source checkout was cloned during the spike:

```bash
git clone --depth=1 --branch 0.10.15 https://github.com/logseq/logseq.git <tmp>/logseq-0.10.15
```

The spike inspected these files from the 0.10.15 tree:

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

## Filesystem graph model findings

- `frontend.handler.repo` creates and manages default graph directories including `logseq/`, `journals/`, and page files under the pages directory.
- `frontend.handler.file` owns file loading and writing helpers such as `load-file`, `alter-file`, and `set-file-content!` for repo files.
- `frontend.fs` abstracts read/write/mkdir/readdir/stat operations over native/node/mobile backends.
- `logseq.graph-parser` parses graph files into page/block transactions; it groups journal files separately from non-journal files during graph loading.
- `logseq.graph-parser.extract` derives page names and blocks from file paths/content before DB transaction.
- `logseq.graph-parser.util` contains path/name helpers such as namespace underline decoding and page-name sanity helpers.
- The DB schema includes graph/page/block state and journal/page attributes, but those are cached/indexed state rather than the safe Phase 1 mutation target.

## Plugin/live API findings

- `src/main/logseq/api.cljs` exports Logseq plugin-facing APIs including app info, user configs, current graph configs, favorites/recent pages, DataScript query integration, and editor/block functionality via API namespaces.
- `libs/src/LSPlugin.ts` defines the plugin SDK types, including plugin identity, base info, block UUID types, editor/database proxy interfaces, UI types, and package config.
- `libs/src/LSPlugin.user.ts` implements the user plugin facade exposed as `window.logseq`. It routes calls through `api:call`, includes `Editor` event/command helpers, and exposes DB query helpers such as `datascript_query`.
- `frontend.handler.plugin` manages high-level plugin behavior, hook installation, API invocation, marketplace/plugin assets, and plugin preferences.

Phase 2 should use this official plugin system only. It must not inject code into the Electron process outside Logseq plugins.

## Phase 1 scope boundary

Phase 1 may implement a Pi extension that:

- Discovers and validates graph roots.
- Lists pages/journals by scanning graph files.
- Reads page and journal Markdown/Org files.
- Searches files deterministically with bounded output.
- Creates pages under `pages/`.
- Appends blocks to pages and journals under `pages/` and `journals/` with serialized per-file mutation.

Phase 1 must not:

- Mutate `~/.logseq/graphs`, DataScript transit cache, IndexedDB, or app support cache.
- Depend on Logseq internals at runtime.
- Reimplement full mldoc parsing.
- Perform arbitrary block tree updates/deletes.
- Escape the selected graph root through traversal, absolute paths, or symlinks.

## Phase 2 scope boundary

Phase 2 is optional and requires the Step 8 stop gate. If approved, it may add a local authenticated bridge using a Logseq plugin installed under `~/.logseq/plugins/pi-bridge` or equivalent user-selected plugin path.

Phase 2 should preserve Phase 1 fallback behavior when Logseq is closed, the plugin is absent, or the bridge is disconnected.

## Open decisions carried forward

- Bridge transport: WebSocket-only vs HTTP+WebSocket vs JSON-RPC-like messages over WebSocket.
- Plugin packaging: build-free JavaScript vs TypeScript with package-local bundling.
- Installation posture: manual docs only vs future helper command.
- Live mutation surface: high-level safe commands only vs direct exposure of selected `logseq.Editor.*` calls.

## Validation evidence

- `jj status --no-pager` inspected on 2026-06-15 and recorded in `docs/progress.md`.
- Logseq app version checked with `defaults read /Applications/Logseq.app/Contents/Info CFBundleShortVersionString`: `0.10.15`.
- Local graph directories checked with `find ~/Documents/logseq -maxdepth 2 -type d`.
- Local graph sample files checked with `find ~/Documents/logseq/pages ~/Documents/logseq/journals -maxdepth 1 -type f`.

## Deferrals

- No package code was added in this spike.
- No local graph files were mutated.
- No real Logseq runtime/plugin smoke was run.
