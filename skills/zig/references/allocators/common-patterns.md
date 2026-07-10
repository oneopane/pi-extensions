# Common allocator patterns

## Arena pattern

```zig
var arena = std.heap.ArenaAllocator.init(std.heap.page_allocator);
defer arena.deinit();
const allocator = arena.allocator();
```

Use when all results share one lifetime.

## Debug allocator pattern

```zig
var debug_allocator: std.heap.DebugAllocator(.{}) = .init;
defer _ = debug_allocator.deinit();
const allocator = debug_allocator.allocator();
```

Use in local tooling or tests when you want stronger diagnostics.

## Fixed buffer pattern

```zig
var backing: [1024]u8 = undefined;
var fba = std.heap.FixedBufferAllocator.init(&backing);
const allocator = fba.allocator();
```

Use when memory must stay inside a bounded local buffer.

## Allocate in helper, free in caller

```zig
fn makeMessage(allocator: std.mem.Allocator) ![]u8
```

This is the default shape for owned return values.

## Avoid needless allocation

If the task is formatting or emitting bytes, prefer:

```zig
fn writeMessage(writer: *std.Io.Writer) !void
```

instead of allocating an intermediate buffer first.
