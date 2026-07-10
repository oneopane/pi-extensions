# Error style

This file covers error-surface design, cleanup patterns, and failure-path expectations.

## Strong defaults

- Prefer precise error sets and composed aliases over `anyerror` in ordinary APIs.
- Translate low-level errors into the API's own vocabulary at the boundary when that makes the contract clearer.
- Put cleanup next to the acquisition it protects.
- Use `defer` for unconditional cleanup.
- Use `errdefer` for rollback during partial construction.
- Document error-side behavior, especially ownership, limits, and partial progress.
- Test the error surface explicitly.

## Precise error sets

Expose the failure domain the caller actually needs to reason about. Prefer exact error sets or composed aliases over a vague catch-all surface.

## Boundary translation

If the implementation fails in terms that are too low-level for the caller, translate those failures at the API boundary into the vocabulary of the API.

## Cleanup and rollback

Place cleanup as close as possible to the acquisition or allocation it protects. This keeps rollback logic local and readable.

```zig
const buf = try allocator.alloc(u8, len);
errdefer allocator.free(buf);
```

Use `defer` when cleanup must always happen. Use `errdefer` when cleanup is only needed if construction fails before ownership is transferred.

## Error-side documentation

Document:

- who owns any partially produced state
- whether partial output remains valid
- whether data is discarded or preserved on error
- which size or limit failures are possible

## Testing failures

- Use `std.testing.expectError` for named failure cases.
- Exercise allocation-failure paths when allocation is part of the API contract.
- Test translated boundary errors, not just the raw underlying ones.

## Situational patterns

- `@branchHint(.cold)` is a low-level tool for obviously cold panic, trap, or diagnostic paths. Do not apply it as a default library-code style rule.
- Sentinel or special-case encodings are acceptable when they clearly save work and remain explainable.

## Quick examples

### Boundary translation

```zig
const ParseError = error{
    InvalidHeader,
    UnsupportedVersion,
};

fn parseHeader(bytes: []const u8) ParseError!Header {
    return decodeHeader(bytes) catch |err| switch (err) {
        error.BadMagic => error.InvalidHeader,
        error.BadVersion => error.UnsupportedVersion,
    };
}
```

### Partial construction with rollback

```zig
fn buildThing(allocator: std.mem.Allocator) !Thing {
    var buf = try allocator.alloc(u8, 256);
    errdefer allocator.free(buf);

    return .{ .buf = buf };
}
```

## Review questions

- Is the error set precise?
- Are low-level failures translated when needed?
- Is cleanup local and obvious?
- Are failure-side ownership and limits documented?
- Are important error paths tested explicitly?
