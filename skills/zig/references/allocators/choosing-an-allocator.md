# Choosing an allocator

## Default decision guide

- Use `std.mem.Allocator` in function signatures when code allocates.
- Use `std.heap.ArenaAllocator` when many allocations share one lifetime and can be dropped together.
- Use `std.heap.DebugAllocator` when you want strong debugging behavior in development.
- Use `std.heap.FixedBufferAllocator` when memory must stay within a fixed buffer.
- Use `std.heap.stackFallback(...)` when small allocations should stay in a local fixed buffer but larger allocations may spill to a fallback allocator.
- Use `std.testing.allocator` inside tests.
- Use `std.heap.page_allocator` mainly as a low-level backing allocator, not as the first teaching choice for general application ownership.

## Practical guidance

### `ArenaAllocator`
Good for:
- parsing
- config loading
- short-lived graph construction
- request-scoped or command-scoped work

Tradeoff:
- individual frees are not the point; the usual pattern is one `deinit()` at the end

### `DebugAllocator`
Good for:
- development-time ownership debugging
- catching leaks and misuse earlier
- code that wants a general allocator during local development

Tradeoff:
- not the lightest runtime choice

### `FixedBufferAllocator`
Good for:
- hard memory caps
- small scratch workspaces
- no-heap or predictable-allocation contexts

Tradeoff:
- allocations fail once the fixed backing buffer is exhausted

### `stackFallback`
Good for:
- small common-case allocations with a larger fallback path
- reducing heap traffic without hard-failing on larger inputs

Tradeoff:
- more moving parts than a plain allocator choice

## Anti-patterns

- Hiding allocator choice inside unrelated helpers.
- Returning owned memory without documenting which allocator produced it.
- Using an arena when objects actually need independent lifetimes.
- Reaching for runtime-polymorphic allocator wrappers when a plain `std.mem.Allocator` value is enough.
