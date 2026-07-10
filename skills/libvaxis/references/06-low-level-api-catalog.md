# Low-Level API Catalog

Use this as a quick index for core low-level primitives.

## Runtime and Terminal

- `vaxis.init(...)` / `Vaxis.init(...)`
  - path: `src/main.zig`, `src/Vaxis.zig`
  - create runtime state.
- `Vaxis.resize(...)`
  - path: `src/Vaxis.zig`
  - allocate/rebuild current and last screen buffers.
- `Vaxis.render(...)`
  - path: `src/Vaxis.zig`
  - diff and emit terminal output.
- `Vaxis.queryTerminal(...)`
  - path: `src/Vaxis.zig`
  - send capability probes, wait for DA1/timeout, then apply detected features.
- `Vaxis.queryTerminalSend(...)` + `Vaxis.enableDetectedFeatures(...)`
  - path: `src/Vaxis.zig`
  - custom-loop split path for probe send and final feature enablement.
- `Tty.init/deinit/writer/read/getWinsize`
  - path: `src/tty.zig`
  - platform I/O control.

## Event Loop and Parsing

- `Loop(T).init/start/stop/nextEvent/tryEvent/postEvent`
  - path: `src/Loop.zig`
  - threaded queue-driven event transport.
- `Parser.parse(...)`
  - path: `src/Parser.zig`
  - raw byte parsing to internal events.
- `event.Event`
  - path: `src/event.zig`
  - parser/loop event vocabulary.

## Drawing Surface

- `Vaxis.window()`
  - path: `src/Vaxis.zig`
  - root window for current frame.
- `Window.child(...)`
  - path: `src/Window.zig`
  - create clipped logical regions.
- `Window.writeCell/readCell/fill/clear`
  - path: `src/Window.zig`
  - direct cell operations.
- `Window.print(...)`
  - path: `src/Window.zig`
  - grapheme/word/no-wrap segment printer.
- `Window.showCursor/hideCursor/setCursorShape`
  - path: `src/Window.zig`

## Data Types

- `Cell`, `Cell.Style`, `Cell.Color`, `Cell.Segment`
  - path: `src/Cell.zig`
- `Key` (+ `matches` helpers)
  - path: `src/Key.zig`
- `Mouse`
  - path: `src/Mouse.zig`

## Helpers

- `gwidth.gwidth(...)`
  - path: `src/gwidth.zig`
- `unicode.graphemeIterator(...)`
  - path: `src/unicode.zig`
- `ctlseqs`
  - path: `src/ctlseqs.zig`
  - treat as protocol constants; avoid hand-rolling sequences unless needed.

## Internal/Advanced

- `InternalScreen`
  - path: `src/InternalScreen.zig`
  - render diff backing store.
- `Loop.handleEventGeneric(...)`
  - path: `src/Loop.zig`
  - custom loop integration path; keep behavior equivalent if reimplemented.
