# Allocation-failure testing

`std.testing.checkAllAllocationFailures(...)` is the main stdlib tool for verifying OOM-path cleanup.

## Required helper shape

The helper under test should:

- take `std.mem.Allocator` as its first argument
- return `!void`
- perform deterministic allocation behavior

## Why use it

It catches bugs that normal success-path tests miss:
- leaked early allocations when a later allocation fails
- swallowed `error.OutOfMemory`
- nondeterministic allocation behavior in code that should be structured

## Good pattern

```zig
fn doWork(allocator: std.mem.Allocator, input: Input) !void
```

Then in the test:

```zig
try std.testing.checkAllAllocationFailures(std.testing.allocator, doWork, .{input});
```

## Review checklist

- every owned allocation has an obvious cleanup path
- `defer` appears immediately after successful allocation when possible
- the helper does not hide global mutable state
- the test passes the same logical input on each run
