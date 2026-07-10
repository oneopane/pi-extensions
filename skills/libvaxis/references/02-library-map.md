# Library Map

## Primary Low-Level Modules

- `libs/libvaxis/src/main.zig`
  - Public entry point and exports.
- `libs/libvaxis/src/Vaxis.zig`
  - Core runtime state, capability negotiation, render/diff engine, terminal feature toggles.
- `libs/libvaxis/src/tty.zig`
  - Platform TTY abstraction (`PosixTty`, `WindowsTty`, `TestTty`).
- `libs/libvaxis/src/Loop.zig`
  - Threaded event loop, parser integration, event forwarding, cap updates.
- `libs/libvaxis/src/Parser.zig`
  - Byte-stream VT parser to internal events.
- `libs/libvaxis/src/event.zig`
  - Internal parser event union.
- `libs/libvaxis/src/Screen.zig`
  - Current frame buffer (`[]Cell`) and cursor/mouse metadata.
- `libs/libvaxis/src/InternalScreen.zig`
  - Last-frame storage and diff support.
- `libs/libvaxis/src/Window.zig`
  - Clipped draw interface and text printing over `Screen`.
- `libs/libvaxis/src/Cell.zig`
  - Cell, style, color, hyperlink, scale data model.
- `libs/libvaxis/src/Key.zig`, `Mouse.zig`
  - Input types and matching semantics.
- `libs/libvaxis/src/gwidth.zig`, `unicode.zig`
  - Grapheme iteration and width calculation.
- `libs/libvaxis/src/ctlseqs.zig`
  - Escape sequence constants.
- `libs/libvaxis/src/queue.zig`
  - Thread-safe bounded queue for event flow.

## Higher-Level Layers (Secondary)

- `libs/libvaxis/src/widgets/*`
  - Immediate-mode widgets built on low-level API.
- `libs/libvaxis/src/vxfw/*`
  - Framework/runtime layer with focus management and widget tree model.

## Terminal Widget Internals (Specialized)

- `libs/libvaxis/src/widgets/terminal/*`
  - Embedded terminal emulator components.
  - Includes PTY support in `widgets/terminal/Pty.zig`.
  - Do not treat as default low-level app testing infrastructure.

## Examples and Bench

- `libs/libvaxis/examples/main.zig`
  - Canonical low-level event loop + render usage.
- `libs/libvaxis/examples/*.zig`
  - Focused feature examples (image, text input, terminal widget, etc).
- `libs/libvaxis/bench/bench.zig`
  - Render overhead and output-byte benchmarks.
