# errdefer during partial construction

## What this idiom is

Use `errdefer` to roll back allocations and acquired resources while a value is being partially constructed.

## Use it when

- construction happens in multiple fallible steps
- ownership has not yet been transferred to the final result
- cleanup is only needed on failure

## Do not use it when

- cleanup must happen on both success and failure
- there is no partial state to roll back

## Why it works well

- keeps rollback local to the acquisition it protects
- makes partial-construction failure paths readable
- prevents leaks during multi-step setup

## Canonical shape

```zig
const buf = try allocator.alloc(u8, len);
errdefer allocator.free(buf);
```

## Example snippets

```zig
fn initThing(allocator: std.mem.Allocator) !Thing {
    const buf = try allocator.alloc(u8, 256);
    errdefer allocator.free(buf);

    const table = try allocator.alloc(u32, 64);
    errdefer allocator.free(table);

    return .{
        .buf = buf,
        .table = table,
    };
}
```

## Common mistakes

- placing cleanup far away from the acquisition
- using one large distant cleanup block for many unrelated resources
- using `defer` when the resource is successfully transferred out

## Review questions

- is cleanup placed right after the acquisition it protects?
- is `errdefer` used only for failure-only rollback?
- does ownership transfer make the cleanup boundary obvious?
