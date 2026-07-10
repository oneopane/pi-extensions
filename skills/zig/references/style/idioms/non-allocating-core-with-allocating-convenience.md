# Non-allocating core with allocating convenience

## What this idiom is

Provide a non-allocating or externally-owned core API first, then add a thin allocator-taking convenience wrapper when that improves ergonomics.

## Use it when

- output can be streamed to a writer
- the caller can provide a buffer
- the core operation can naturally mutate in place
- you want both performance flexibility and an easy convenience API

## Do not use it when

- the operation naturally produces owned data and there is no useful lower-level core
- the non-allocating layer would be artificial or much harder to use correctly

## Why it works well

- keeps ownership explicit
- improves testability
- gives callers control over allocation strategy
- supports both hot paths and convenience paths

## Canonical shapes

```zig
fn formatThing(writer: *std.Io.Writer, thing: Thing) !void
fn allocFormatThing(allocator: std.mem.Allocator, thing: Thing) ![]u8
```

## Example snippets

```zig
fn writeThing(writer: *std.Io.Writer, thing: Thing) !void {
    try writer.print("{s}:{d}", .{ thing.name, thing.value });
}

fn allocThing(allocator: std.mem.Allocator, thing: Thing) ![]u8 {
    var list = std.ArrayList(u8){};
    defer list.deinit(allocator);
    var writer = list.writer(allocator);
    try writeThing(&writer, thing);
    return try list.toOwnedSlice(allocator);
}
```

## Common mistakes

- only providing the allocating wrapper
- making the convenience wrapper the real implementation instead of the thin layer
- hiding allocation behind unrelated state

## Review questions

- is there a natural non-allocating or externally-owned core here?
- is the convenience wrapper thin and explicit about allocation?
- would a writer or caller buffer be a better primary surface?
