# Minimal Low-Level App Template

Use this when generating a from-scratch low-level libvaxis app.

## Required Elements

1. Allocator setup.
2. `Tty.init` + `vaxis.init`.
3. `Loop(Event)` setup and `start`.
4. Optional alt-screen and `queryTerminal`.
5. Event loop with explicit `.winsize -> vx.resize(...)` handling.
6. Frame draw via `vx.window()`.
7. `vx.render(...)`.
8. Graceful exit with `Ctrl-C`.

## Skeleton

```zig
const std = @import("std");
const vaxis = @import("vaxis");

const Event = union(enum) {
    key_press: vaxis.Key,
    winsize: vaxis.Winsize,
};

pub const panic = vaxis.panic_handler;

pub fn main() !void {
    var gpa = std.heap.GeneralPurposeAllocator(.{}){};
    defer _ = gpa.deinit();
    const alloc = gpa.allocator();

    var io_buf: [1024]u8 = undefined;
    var tty = try vaxis.Tty.init(&io_buf);
    defer tty.deinit();

    var vx = try vaxis.init(alloc, .{});
    defer vx.deinit(alloc, tty.writer());

    var loop: vaxis.Loop(Event) = .{ .tty = &tty, .vaxis = &vx };
    try loop.init();
    try loop.start();
    defer loop.stop();

    try vx.enterAltScreen(tty.writer());
    try vx.queryTerminal(tty.writer(), std.time.ns_per_s);

    while (true) {
        const event = loop.nextEvent();
        switch (event) {
            .winsize => |ws| try vx.resize(alloc, tty.writer(), ws),
            .key_press => |key| if (key.matches('c', .{ .ctrl = true })) break,
        }

        const win = vx.window();
        win.clear();
        _ = win.printSegment(.{ .text = "hello libvaxis" }, .{ .row_offset = 1, .col_offset = 1 });
        try vx.render(tty.writer());
    }
}
```

## Safe Defaults

- Recompute windows every frame.
- Keep draw pure relative to app state.
- Render only after state changes when possible.
- Copy transient input text if storing beyond current event.
