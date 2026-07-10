# Core Lifecycle: init -> loop -> draw -> render -> shutdown

## Initialization

1. Create allocator.
2. Initialize tty:
   - `var tty = try vaxis.Tty.init(&buffer);`
   - path: `libs/libvaxis/src/tty.zig`
3. Initialize runtime:
   - `var vx = try vaxis.init(alloc, .{});`
   - path: `libs/libvaxis/src/main.zig`, `Vaxis.zig`
4. Initialize event loop:
   - `var loop: vaxis.Loop(Event) = .{ .tty = &tty, .vaxis = &vx };`
   - `try loop.init();`
   - `try loop.start();`
   - path: `libs/libvaxis/src/Loop.zig`
5. Enter alt screen (optional but common):
   - `try vx.enterAltScreen(tty.writer());`
6. Query capabilities:
   - `try vx.queryTerminal(tty.writer(), timeout_ns);`
   - blocks until DA1 wakeup or timeout, then applies `enableDetectedFeatures(...)`
   - path: `libs/libvaxis/src/Vaxis.zig`

## Event Loop

- Consume events with `loop.nextEvent()` or `loop.tryEvent()`.
- Handle `winsize` immediately:
  - `try vx.resize(alloc, tty.writer(), ws);`
- Mutate application state based on key/mouse/paste/focus events.

## Draw Phase

- Obtain root window each frame:
  - `const win = vx.window();`
- Clear and draw immediate-mode content:
  - `win.clear();`
  - `win.child(...)`, `writeCell(...)`, `print(...)`, cursor methods.

## Render/Present

- Call `try vx.render(tty.writer());`
- Rendering compares current `screen` against `screen_last` and emits minimal output.

## Shutdown

1. `loop.stop()` to join input thread.
2. `vx.deinit(alloc_or_null, tty.writer())` to reset terminal modes and free memory if desired.
3. `tty.deinit()` to restore terminal state.

## Lifecycle Invariants

- Always process `.winsize` when rendering to screen.
- Run capability query after entering alt screen when alt screen is used.
- For custom loop integrations, pair `queryTerminalSend(...)` with equivalent cap-event handling and `enableDetectedFeatures(...)`.
- Treat windows as per-frame values; recreate after resizes.
