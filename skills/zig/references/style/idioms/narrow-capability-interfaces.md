# Narrow capability interfaces

## What this idiom is

Accept the narrowest capability a helper needs instead of passing a broad context object.

## Use it when

- a helper only needs allocation
- a helper only writes bytes
- a helper only reads bytes
- a helper only needs directory-relative filesystem access

## Do not use it when

- the broader object is genuinely the natural unit of the operation
- narrowing the signature would obscure important invariants

## Why it works well

- makes ownership clearer
- keeps helpers easy to test
- reduces coupling
- improves reuse

## Canonical shapes

```zig
fn formatThing(writer: *std.Io.Writer, thing: Thing) !void
fn loadThing(allocator: std.mem.Allocator, bytes: []const u8) !Thing
```

## Example snippets

```zig
fn writeUser(writer: *std.Io.Writer, user: User) !void {
    try writer.print("{s}:{d}\n", .{ user.name, user.id });
}
```

```zig
fn parseUser(allocator: std.mem.Allocator, bytes: []const u8) !User {
    // ...
}
```

## Common mistakes

- passing a giant app context when only one field is needed
- forcing allocation when a writer or caller buffer would work
- coupling a helper to state it does not need

## Review questions

- can this helper accept a narrower parameter?
- is allocation being forced unnecessarily?
- is the helper coupled to application state it does not actually need?
