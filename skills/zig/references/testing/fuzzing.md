# Fuzzing

Current Zig provides fuzzing support for unit tests.

## What to use

For test code, use `std.testing.fuzz(...)` with a small test context and a fuzz target function.

Current stdlib shape:
- the fuzz target is typically `fn testOne(context: ContextType, smith: *std.testing.Smith) !void`
- the test block calls `try std.testing.fuzz(context, testOne, .{})`

## How to run it

### In a package build

Preferred workflow:

```bash
zig build test --fuzz=10K
```

Use a bounded fuzz run first so the agent gets feedback and returns.

If you omit the limit:

```bash
zig build test --fuzz
```

Zig enables the build-system web UI and keeps fuzzing continuously.

## Good agent behavior

- start with ordinary `zig test` or `zig build test`
- when adding or hardening parser/state-machine logic, run a bounded fuzz pass such as `--fuzz=1K` or `--fuzz=10K`
- only use unbounded fuzzing when intentionally entering a long-lived interactive fuzz session
- keep fuzz targets deterministic apart from the generated input stream

## Using `std.testing.Smith`

`Smith` is the current stdlib helper used by `std.testing.fuzz`.

It is useful for:
- generating structured choices
- generating bytes into slices
- stopping cleanly with `smith.eos()`

## When fuzzing is especially useful

- parsers
- binary/text decoders
- state machines
- compaction/serialization logic
- code with many small branching decisions over untrusted input

## Keep fuzz tests small

A good fuzz target should:
- build just enough structure to exercise invariants
- assert properties, not exact random outputs
- avoid unnecessary side effects
- clean up allocations with `defer`
