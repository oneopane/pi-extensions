# Zig allocators

This section covers allocator choices and ownership patterns for current Zig `0.16-dev` style code.

## Read this section when you need to...

- choose an allocator for a new subsystem: read `choosing-an-allocator.md`
- define who owns allocations and who frees them: read `ownership-and-lifetimes.md`
- copy common allocation patterns: read `common-patterns.md`
- write allocator-aware tests or OOM-path tests: read `testing-and-oom.md`

## Current-version note

In current Zig stdlib, `std.heap.GeneralPurposeAllocator` is a deprecated alias of `DebugAllocator`. Do not teach or introduce it as the primary modern concept when writing new code for current Zig unless a codebase already uses that name.
