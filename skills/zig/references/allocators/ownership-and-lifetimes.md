# Ownership and lifetimes

## Core rule

If a function allocates, make ownership obvious.

That usually means one of these shapes:

- caller passes `allocator`, callee returns owned memory, caller frees it
- caller passes `allocator`, callee fills caller-owned output structures
- caller passes arena allocator for batch-lifetime results

## Preferred API shapes

### Return owned memory

```zig
fn parseThing(allocator: std.mem.Allocator, input: []const u8) !Thing
```

Use when the caller owns the returned value and is responsible for cleanup.

### Write into caller-provided storage

```zig
fn formatThing(writer: *std.Io.Writer, thing: Thing) !void
```

Use when allocation is unnecessary and a capability-style output sink is enough.

### Borrow data

```zig
fn fieldName(thing: *const Thing) []const u8
```

Use when the returned slice aliases existing storage. Document that the result is borrowed.

## Decision checklist

Before returning memory, answer:

1. who frees it?
2. which allocator created it?
3. does the returned data borrow from temporary storage?
4. would a writer or caller-owned buffer be better?

## Arena-specific guidance

Arena allocation is a lifetime decision, not just a convenience trick.

Use an arena when many values naturally die together. Do not use an arena just to avoid thinking about ownership.

## Review checklist

When reviewing allocator-using code, check:

- allocator parameter is explicit where needed
- cleanup uses `defer` or another obvious structured path
- borrowed vs owned results are clear
- temporary buffers do not escape their lifetime
- tests cover both success and failure paths for nontrivial allocation logic
