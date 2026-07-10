# libvaxis Reference Index

Use this file to choose the minimum set of references needed for a task.

## Quick Routing

- Understand codebase layout -> `02-library-map.md`
- Understand runtime lifecycle -> `03-core-lifecycle.md`
- Understand input decoding and events -> `04-input-pipeline.md`
- Understand rendering and terminal output -> `05-render-pipeline.md`
- Explore low-level API by type/function -> `06-low-level-api-catalog.md`
- Start a custom app -> `07-minimal-template.md` + `08-app-patterns.md`
- Test or debug behavior (including pilotty integration traces) -> `09-testing-debugging.md`
- Improve throughput and reduce churn -> `10-performance.md`
- Identify known rough edges and mitigations -> `11-sharp-edges.md`
- Dive into control sequences and capability probes -> `12-terminal-protocols.md`

## Source Root

All paths are relative to repository root:

- `libs/libvaxis/src/*`
- `libs/libvaxis/examples/*`
- `libs/libvaxis/bench/bench.zig`
- `libs/libvaxis/README.md`
- `libs/libvaxis/USAGE.md`

## Golden Rule

Prefer direct source citations for all claims, especially:

- lifecycle calls (`init/start/query/resize/render/deinit`)
- capability detection (`queryTerminal`/`queryTerminalSend`, parser events including `cap_*` and explicit-width/scaled-text query responses)
- ownership/lifetime behavior (`Key.text`, paste payload)
- testing model (`TestTty` vs PTY widget internals) and `pilotty` integration traces
