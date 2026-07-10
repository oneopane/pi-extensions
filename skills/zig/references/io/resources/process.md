# Zig `std.Io` process integration

## Why process support lives here

`std.Io` is a runtime interface, not only a stream namespace. The local stdlib vtable includes process-related operations directly.

That means process and runtime operations are part of the same `io: std.Io` model as files, networking, clocks, and cancellation.

## `std.process.Init`

In modern Zig, the idiomatic application entrypoint is:

```zig
pub fn main(init: std.process.Init) !void {
    const io = init.io;
    const gpa = init.gpa;
    _ = gpa;
}
```

Practical guidance:
- application code usually gets `io` from `std.process.Init`
- library code should usually accept `io: std.Io` explicitly if it performs real I/O or runtime operations

## Process-facing capabilities in `std.Io`

From the local stdlib surface, `std.Io` includes support for:
- opening the current executable
- querying executable path
- querying current path
- changing current directory or current path
- spawning processes
- replacing the current process
- waiting for child processes
- killing child processes
- coordinating stderr locking as part of runtime/process-adjacent behavior

## Current process and path operations

These belong to the same runtime abstraction as file and directory operations.

Use them when your task needs:
- current working directory inspection or mutation
- executable lookup
- runtime path management

The `Io.VTable` makes this especially visible by placing:
- `processExecutableOpen`
- `processExecutablePath`

next to other runtime-facing hooks rather than burying them in an unrelated namespace.

## Spawning and replacing processes

`std.Io` includes spawn and replace operations in its runtime-facing surface.

High-level implication:
- process lifecycle work is part of the runtime model, not an unrelated side API

## Child process control

The runtime also includes child-management operations such as:
- wait
- kill

These fit naturally into the same concurrency and cancellation-aware environment as the rest of `std.Io`.

## Process adjacency of stderr locking

Advanced readers comparing docs to `Io.VTable` will notice that stderr locking sits beside executable and process helpers:
- `processExecutableOpen`
- `processExecutablePath`
- `lockStderr`
- `tryLockStderr`
- `unlockStderr`

That placement is a useful clue for taxonomy:
- stderr locking is terminal-related in day-to-day usage
- but it is also part of the runtime/process-adjacent coordination surface, not merely a generic file helper

So when documenting `std.Io`, it is reasonable to cross-link stderr coordination from both the terminal and process views.

## Mental model

A useful rule is:
- treat process operations as resource/runtime operations routed through `io`
- do not mentally separate them too far from file, network, or time operations when building the namespace map
- remember that stderr coordination belongs to this runtime-adjacent layer even though it is commonly used for terminal output

## Related docs

- `../model.md` — namespace taxonomy
- `../resources.md` — resource overview
- `../concurrency.md` — task and cancellation model
- `terminal-and-stderr.md` — terminal output and stderr locking details
