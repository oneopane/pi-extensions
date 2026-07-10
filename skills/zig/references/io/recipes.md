# Zig `std.Io` recipes

All examples assume the Zig `0.16`-style `std.process.Init` entrypoint.

## 1. Buffered stdout printing with correct flushing

```zig
const std = @import("std");

pub fn main(init: std.process.Init) !void {
    const io = init.io;

    var buf: [4096]u8 = undefined;
    var stdout = std.Io.File.stdout().writer(io, &buf);
    defer stdout.flush() catch {};

    try stdout.interface.print("hello {s}\n", .{"world"});
}
```

Notes:
- `stdout` is a `std.Io.File.Writer` wrapper.
- `stdout.interface` is the generic `std.Io.Writer`.
- `stdout.flush()` returns the underlying file error set, which is usually more useful than `stdout.interface.flush()`.

## 2. Read all of stdin safely with `allocRemaining`

```zig
const std = @import("std");

pub fn main(init: std.process.Init) !void {
    const io = init.io;
    const gpa = init.gpa;

    var in_buf: [8 * 1024]u8 = undefined;
    var stdin_reader = std.Io.File.stdin().reader(io, &in_buf);

    const max = 1024 * 1024; // 1 MiB
    const bytes = stdin_reader.interface.allocRemaining(gpa, .limited(max)) catch |err| switch (err) {
        error.ReadFailed => return stdin_reader.err.?,
        error.StreamTooLong => return err,
        error.OutOfMemory => return err,
    };
    defer gpa.free(bytes);

    var out_buf: [4096]u8 = undefined;
    var stdout = std.Io.File.stdout().writer(io, &out_buf);
    defer stdout.flush() catch {};

    try stdout.interface.print("stdin: {d} bytes\n", .{bytes.len});
}
```

## 3. Line-oriented stdin reading with `takeDelimiterExclusive`

```zig
const std = @import("std");

pub fn main(init: std.process.Init) !void {
    const io = init.io;

    var in_buf: [8 * 1024]u8 = undefined;
    var stdin_reader = std.Io.File.stdin().reader(io, &in_buf);

    var out_buf: [4096]u8 = undefined;
    var stdout = std.Io.File.stdout().writer(io, &out_buf);
    defer stdout.flush() catch {};

    while (true) {
        const line = stdin_reader.interface.takeDelimiterExclusive('\n') catch |err| switch (err) {
            error.EndOfStream => break,
            error.ReadFailed => return stdin_reader.err.?,
            error.StreamTooLong => return err,
        };

        try stdout.interface.print("line: {s}\n", .{line});
    }
}
```

Notes:
- `line` aliases the reader buffer.
- use it before the next read, or copy it if it must outlive the next read.

## 4. Read a whole file into memory with `Dir.readFileAlloc`

```zig
const std = @import("std");

pub fn main(init: std.process.Init) !void {
    const io = init.io;
    const gpa = init.gpa;

    const path = "README.md";
    const bytes = try std.Io.Dir.cwd().readFileAlloc(io, path, gpa, .limited(10 * 1024 * 1024));
    defer gpa.free(bytes);

    var out_buf: [4096]u8 = undefined;
    var stdout = std.Io.File.stdout().writer(io, &out_buf);
    defer stdout.flush() catch {};

    try stdout.interface.print("{s}: {d} bytes\n", .{ path, bytes.len });
}
```

## 5. Stream a file to stdout

```zig
const std = @import("std");

pub fn main(init: std.process.Init) !void {
    const io = init.io;
    const gpa = init.gpa;

    var args = try init.minimal.args.iterateAllocator(gpa);
    defer args.deinit();
    _ = args.skip();

    const path = args.next() orelse return error.MissingPath;

    var file = try std.Io.Dir.cwd().openFile(io, path, .{ .mode = .read_only });
    defer file.close(io);

    var in_buf: [64 * 1024]u8 = undefined;
    var r = file.reader(io, &in_buf);

    var out_buf: [64 * 1024]u8 = undefined;
    var stdout = std.Io.File.stdout().writer(io, &out_buf);
    defer stdout.flush() catch {};

    _ = r.interface.streamRemaining(&stdout.interface) catch |err| switch (err) {
        error.ReadFailed => return r.err.?,
        error.WriteFailed => return stdout.err.?,
    };
}
```

Notes:
- `streamRemaining` is usually the right starting point for bulk copies.
- file-to-writer streaming can enable optimized stdlib fast paths.

## 6. Compose adapters: limit plus counting writer

```zig
const std = @import("std");

pub fn main(init: std.process.Init) !void {
    const io = init.io;

    var file = try std.Io.Dir.cwd().openFile(io, "README.md", .{ .mode = .read_only });
    defer file.close(io);

    var buf: [16 * 1024]u8 = undefined;
    var r = file.reader(io, &buf);

    var limited = r.interface.limited(.limited(4 * 1024), &.{});
    var counting = std.Io.Writer.Discarding.init(&.{});

    _ = limited.interface.streamRemaining(&counting.writer) catch |err| switch (err) {
        error.ReadFailed => return r.err.?,
        error.WriteFailed => unreachable,
    };

    var out_buf: [4096]u8 = undefined;
    var stdout = std.Io.File.stdout().writer(io, &out_buf);
    defer stdout.flush() catch {};

    try stdout.interface.print("counted {d} bytes\n", .{counting.count});
}
```

## 7. Build an owned string with `Writer.Allocating`

```zig
const std = @import("std");

pub fn main(init: std.process.Init) !void {
    const gpa = init.gpa;
    const io = init.io;

    var a = std.Io.Writer.Allocating.init(gpa);
    defer a.deinit();

    try a.writer.print("pid={d}\n", .{std.posix.system.getpid()});

    const msg = try a.toOwnedSlice();
    defer gpa.free(msg);

    var out_buf: [4096]u8 = undefined;
    var stdout = std.Io.File.stdout().writer(io, &out_buf);
    defer stdout.flush() catch {};

    try stdout.interface.writeAll(msg);
}
```

## 8. Implement a custom `std.Io.Writer` adapter

```zig
const std = @import("std");

pub const CountingWriter = struct {
    count: u64 = 0,
    child: *std.Io.Writer,

    interface: std.Io.Writer = .{
        .buffer = &.{},
        .vtable = &.{ .drain = drain },
    },

    pub fn init(child: *std.Io.Writer) CountingWriter {
        return .{ .child = child };
    }

    fn drain(w: *std.Io.Writer, data: []const []const u8, splat: usize) std.Io.Writer.Error!usize {
        const self: *CountingWriter = @alignCast(@fieldParentPtr("interface", w));

        self.count += @intCast(std.Io.Writer.countSplat(data, splat));
        return self.child.writeSplat(data, splat);
    }
};
```

## 9. Spawn a group of tasks and await them together

```zig
const std = @import("std");

fn worker(io: std.Io, id: usize) std.Io.Cancelable!void {
    _ = id;
    try io.sleep(.fromMilliseconds(10), .awake);
}

pub fn main(init: std.process.Init) !void {
    const io = init.io;

    var group: std.Io.Group = .init;
    group.async(io, worker, .{ io, 1 });
    group.async(io, worker, .{ io, 2 });

    try group.await(io);
}
```

Use `Group` when you care about task lifetime as a set, not about collecting typed results one-by-one.

## 10. Wait on an event

```zig
const std = @import("std");

pub fn main(init: std.process.Init) !void {
    const io = init.io;
    var event: std.Io.Event = .unset;

    event.set(io);
    try event.wait(io);
}
```

## 11. Use a queue for producer/consumer coordination

```zig
const std = @import("std");

pub fn main(init: std.process.Init) !void {
    const io = init.io;
    var storage: [8]u32 = undefined;
    var q = std.Io.Queue(u32).init(&storage);

    try q.putOne(io, 42);
    const value = try q.getOne(io);
    _ = value;
}
```

Use `Queue` when you are moving values between producers and consumers. Use `Group` or `Select` when the problem is task orchestration instead.

## 12. When to stop and switch abstractions

If your code starts talking about:
- explicit operation submission
- completion iteration
- operation batches

read `operations.md`. That is the lower-level layer below ordinary stream and task helpers.
