# API style

This file covers default Zig API-shaping guidance: capability width, ownership visibility, allocation visibility, mutation, and method-vs-function choices.

## Core posture

Use this file for default API-shaping guidance. If the question becomes a comparison among competing API families, abstraction strategies, or dispatch models, continue to `../tradeoffs/api.md` after reading this file.

Good Zig APIs make these things easy to answer:

- what does this function need?
- who owns the memory?
- who frees what?
- does this allocate?
- is this mutating existing state or producing a new value?

## Strong defaults

- Accept the narrowest capability that does the job.
- Make ownership transfer obvious in names and docs.
- Put the non-allocating or externally-owned core first, then add allocating convenience on top when natural.
- Make allocator ownership explicit at the API boundary.
- Use methods when an operation naturally acts on receiver state.
- Use free functions when the operation is stateless, formatting-oriented, or a factory.
- Mutate existing state in place when there is already a receiver; return values when the operation is pure or ownership changes.

## Capability width

Prefer parameters such as:

- `std.mem.Allocator`
- `*std.Io.Writer`
- `*std.Io.Reader`
- `std.fs.Dir`
- exact slices or structs

Prefer these over giant context objects when the helper only needs one or two capabilities.

## Ownership and lifetimes

- Say when the caller owns returned memory.
- Say when the callee takes ownership.
- Keep borrowed vs owned values obvious in naming and docs.
- If cleanup is non-trivial, document it where the API is introduced.

## Allocation visibility

The default preference is:

1. caller-provided buffer
2. writer/reader/in-place mutation
3. explicit allocator-taking convenience wrapper

Do not hide heap allocation behind ambient state unless the surrounding design clearly justifies it.

## Methods vs free functions

Use methods when the operation naturally belongs to receiver state:

```zig
try list.append(gpa, item);
try writer.writeAll(bytes);
```

Use free functions when there is no meaningful receiver or when the operation acts like formatting, parsing, or construction:

```zig
const text = try std.fmt.allocPrint(gpa, "{d}", .{value});
const thing = try parseThing(gpa, bytes);
```

## Managed vs unmanaged

If a type stores an allocator in every instance, ask whether that cost or coupling matters enough to justify an unmanaged companion. Do not split into managed and unmanaged forms by default; use the split only when it meaningfully helps.

See also:
- `idioms/managed-vs-unmanaged-types.md`
- `../tradeoffs/api.md`

## Quick examples

### Narrow capability input

```zig
fn formatThing(writer: *std.Io.Writer, thing: Thing) !void {
    try writer.print("{s}\n", .{thing.name});
}
```

### Non-allocating core plus convenience layer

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

## Review questions

- Does this API accept the narrowest capability it actually needs?
- Is ownership obvious from the name and docs?
- Is allocation visible?
- Is there a non-allocating core when that would be natural?
- Is this a method because it acts on state, or would a free function be clearer?
