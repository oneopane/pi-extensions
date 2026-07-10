# Static vs runtime dispatch

## What this idiom is

Prefer static dispatch first. Use runtime dispatch only when the choice is genuinely runtime-driven or open-ended.

## Use static dispatch when

- the set of implementations is known at compile time
- performance and inlining matter
- the API is mostly internal
- the abstraction can stay simple and explicit

## Use runtime dispatch when

- behavior is selected from runtime configuration
- heterogeneous implementations must be stored together
- plugin, callback, or external boundaries require indirection
- a type-erased or interface-based boundary clearly simplifies the design

## Why it works well

Starting concrete keeps Zig code simpler. Add runtime indirection only when the real problem requires it.

## Canonical shapes

Static dispatch usually means:

- concrete types
- comptime type parameters
- small generic helpers
- tagged unions when the runtime set is closed

Runtime dispatch usually means:

- function pointers
- interface structs
- type erasure

## Example snippets

```zig
fn hashBytes(hasher: anytype, bytes: []const u8) void {
    hasher.update(bytes);
}
```

```zig
const Backend = union(enum) {
    memory: MemoryBackend,
    sqlite: SqliteBackend,
};
```

## Common mistakes

- using runtime dispatch just to avoid writing a small generic helper
- introducing interface layers before a real second implementation exists
- mixing `anytype` and runtime dispatch without a clear reason

## Review questions

- is the choice really runtime-driven?
- is the set of variants closed?
- would a concrete or comptime design be simpler?
