# Allocators in tests and OOM paths

## Use `std.testing.allocator`

For ordinary tests, prefer `std.testing.allocator` unless the test is explicitly about another allocator.

Benefits:
- aligned with std test patterns
- good default leak detection behavior in tests
- easy to thread through helper functions

## Use `std.testing.checkAllAllocationFailures`

This helper is the best current stdlib tool for allocation-failure testing.

Requirements from current std:
- the tested helper must take `std.mem.Allocator` as its first argument
- the helper must return `!void`
- allocation behavior must be deterministic across runs

Use it when cleanup correctness matters under partial failure.

## Temp files and allocators

When tests need filesystem state as well as allocations:
- use `std.testing.tmpDir(.{})`
- use `defer tmp.cleanup()`
- keep allocation and filesystem ownership easy to see in the test body

## Good test shape

- extract allocation-heavy logic into an allocator-first helper
- keep the `test { ... }` block small
- use `defer` for every owned allocation in the helper
- let `checkAllAllocationFailures` exercise every allocation site
