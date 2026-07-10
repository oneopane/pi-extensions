# Zig `std.Io` resources and domain APIs

## What counts as a resource or domain module here

This section groups the OS-facing and runtime-facing parts of `std.Io` that are not the generic `Reader` and `Writer` stream interfaces.

Main categories:
- files and directories
- networking
- process integration
- time and randomness
- terminal and stderr coordination

Common pattern:
- these APIs often take `io: std.Io`
- they may expose concrete wrappers that in turn provide generic `Reader` or `Writer` interfaces

## Resource principle

At a high level, code should usually reason about:
- `io: std.Io`
- resource handles or wrappers such as `File`, `Dir`, or `net.Stream`

High-level code usually should not care about which backend implements `io`.

## Files and directories

This category includes:
- `std.Io.File`
- `std.Io.Dir`
- stdio handles
- file and directory metadata/path operations
- file readers and writers
- memory maps
- atomic file workflows

Read:
- `resources/files-and-dirs.md`

## Networking

This category includes:
- `std.Io.net`
- address types
- sockets
- streams
- servers
- host lookup

Read:
- `resources/networking.md`

## Process integration

`std.Io` also participates in runtime and process operations.
This includes:
- obtaining `io` from `std.process.Init`
- current path and current directory operations
- spawning and replacing processes
- child wait and kill operations
- executable lookup and opening
- stderr locking as part of the process/runtime surface

Read:
- `resources/process.md`

## Time and randomness

This category includes:
- `Clock`
- `Timestamp`
- `Duration`
- `Timeout`
- `sleep`
- `random`
- `randomSecure`

Read:
- `resources/time-and-random.md`

## Terminal and stderr coordination

This category includes:
- `std.Io.Terminal`
- terminal mode and color support
- `lockStderr`
- `tryLockStderr`
- `unlockStderr`

These APIs are terminal-facing, but they also sit adjacent to the process/runtime surface in `Io.VTable`, alongside executable-path and process helpers rather than the ordinary file read/write operations.

Read:
- `resources/terminal-and-stderr.md`

## Resources vs stream interfaces

Important distinction:
- resources are concrete handles, wrappers, and OS-facing facilities
- `Reader` and `Writer` are generic stream interfaces that resources often expose

Examples:
- `File` is a resource handle
- `File.Writer` is a wrapper over that resource
- `std.Io.Writer` is the generic stream interface used for composition
- `File.MemoryMap` is a mapped-file resource, not a stream interface

## Related docs

- `model.md` — namespace map
- `streams.md` — generic stream interfaces
- `recipes.md` — common resource usage patterns
