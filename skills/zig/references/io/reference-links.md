# Zig `std.Io` reference links

## Local toolchain note

This reference set was validated against the active local Zig toolchain:
- Zig version: `0.16.0-dev.2979+e93834410`
- stdlib root: `/Users/oneopane/.local/share/zigup/0.16.0-dev.2979+e93834410/files/lib/std`

Verification rule:
- if current behavior differs from these notes, trust the local Zig toolchain and stdlib source over the skill docs

## Tooling note

This toolchain provides `zig std`, not `zig doc`.
For authoritative validation, inspect local stdlib source directly.

## Primary stdlib source entry points

- `lib/std/Io.zig` — top-level `std.Io` interface, vtable, task orchestration, cancellation, synchronization, queues, time, randomness, networking hooks, and low-level operations
- `lib/std/Io/Reader.zig` — reader interface and parsing helpers
- `lib/std/Io/Writer.zig` — writer interface, formatting helpers, and built-in writers
- `lib/std/Io/File.zig` — file handle, stdio handles, file wrappers, memory maps, and atomic file workflows
- `lib/std/Io/Dir.zig` — directory operations and filesystem helpers
- `lib/std/Io/net.zig` — networking types including sockets, streams, servers, addresses, and lookup helpers
- `lib/std/Io/Terminal.zig` — terminal abstraction and color-related support
- `lib/std/Io/RwLock.zig` — read-write lock primitive
- `lib/std/Io/Semaphore.zig` — semaphore primitive

## High-value symbol checklist

### Core runtime and taxonomy
- `std.Io`
- `std.Io.VTable`
- `std.Io.Limit`
- `std.Io.Cancelable`
- `std.Io.UnexpectedError`

### Streams
- `std.Io.Reader`
- `std.Io.Reader.Limited`
- `std.Io.Writer`
- `std.Io.Writer.Discarding`
- `std.Io.Writer.Allocating`
- `std.Io.Writer.fixed`
- `std.Io.File.Reader`
- `std.Io.File.Writer`

### Resources
- `std.Io.File`
- `std.Io.Dir`
- `std.Io.net.Stream`
- `std.Io.net.Server`
- `std.Io.Terminal`

### Concurrency and synchronization
- `std.Io.Future`
- `std.Io.Group`
- `std.Io.Select`
- `std.Io.Queue`
- `std.Io.TypeErasedQueue`
- `std.Io.Mutex`
- `std.Io.Condition`
- `std.Io.Event`
- `std.Io.RwLock`
- `std.Io.Semaphore`
- `std.Io.futexWait`
- `std.Io.checkCancel`
- `std.Io.swapCancelProtection`

### Low-level operation layer
- `std.Io.Operation`
- `std.Io.operate`
- `std.Io.operateTimeout`
- `std.Io.Batch`

### Runtime-facing extras
- `std.Io.Clock`
- `std.Io.Timestamp`
- `std.Io.Duration`
- `std.Io.Timeout`
- `std.Io.sleep`
- `std.Io.random`
- `std.Io.randomSecure`
- `std.Io.lockStderr`
- `std.Io.tryLockStderr`

## Backend note

For most high-level code, backend internals should not matter.
If backend behavior does matter, inspect:
- `lib/std/Io/Threaded.zig`
- `lib/std/Io/Uring.zig`
- `lib/std/Io/Kqueue.zig`
- `lib/std/Io/Dispatch.zig`

Remember that `std.Io.Evented` is a high-level alias, and platform-specific evented implementations are secondary to the main `io: std.Io` model.
