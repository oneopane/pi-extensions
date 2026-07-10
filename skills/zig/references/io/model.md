# Zig `std.Io` model and namespace map

## What `std.Io` is

`std.Io` is a runtime-selected cross-platform interface that centralizes:

- stream I/O abstractions
- filesystem and directory operations
- networking
- process integration
- time, clocks, sleeping, and timeouts
- randomness
- task orchestration and cancellation
- synchronization and coordination primitives
- low-level operation batching

From local stdlib source, `std.Io` is not only "reader/writer stuff". It is a broader runtime interface.

## Core interface shape

At the center is:

```zig
const Io = struct {
    userdata: ?*anyopaque,
    vtable: *const Io.VTable,
};
```

The concrete backend owns the implementation details. High-level code usually works with `io: std.Io` and should not care which backend is instantiated.

Practical rule:
- prefer passing `io: std.Io` through APIs
- avoid backend-specific reasoning unless the task explicitly needs it

## Main namespace categories

### 1. Core runtime interface

These define the common runtime-facing layer:

- `std.Io`
- `std.Io.VTable`
- `std.Io.Limit`
- `std.Io.Cancelable`
- `std.Io.UnexpectedError`

This is the layer that all other `std.Io` facilities route through.

### 2. Stream interfaces

These are generic buffered stream abstractions:

- `std.Io.Reader`
- `std.Io.Writer`

Important distinction:
- `Reader` and `Writer` are **not** resource modules
- they are reusable stream interfaces that resource wrappers and adapters expose

Examples:
- `std.Io.File.Reader` wraps a file and embeds a generic `std.Io.Reader`
- `std.Io.File.Writer` wraps a file and embeds a generic `std.Io.Writer`
- `std.Io.net.Stream.Reader` and `.Writer` do the same for sockets

Read `streams.md` for details.

### 3. Resource and domain modules

These represent OS-facing domains and concrete handles or facilities:

- `std.Io.File`
- `std.Io.Dir`
- `std.Io.net`
- `std.Io.Terminal`
- process-related operations exposed through the `Io` runtime
- clock, timeout, sleep, and randomness support exposed through the `Io` runtime

Common pattern:
- resource APIs often take `io: std.Io`
- resource wrappers often expose `Reader` or `Writer` interfaces for generic stream work

Read `resources.md` and the `resources/` deep dives.

### 4. Task orchestration and cancellation

This is the higher-level task layer.

#### Verified top-level declarations in `Io.zig`

These names are directly exported at the top level of `std.Io`:

- `std.Io.Future(Result)` — a **type factory function**, not a monomorphic concrete type
- `std.Io.async`
- `std.Io.concurrent`
- `std.Io.Group`
- `std.Io.Select(Union)` — a **type factory function**, not a single concrete type
- cancellation helpers such as `recancel`, `swapCancelProtection`, and `checkCancel`
- `std.Io.CancelProtection`

Important distinction:
- `Future(Result)` and `Select(Union)` are generated types parameterized by a result type or tagged union type
- `Group` is a concrete top-level struct
- `async`/`concurrent` are top-level functions that return `Future(...)`

Practical consequence:
- saying "`std.Io.Future` exists" is only precise if you mean the generic type factory `Future(Result)`
- saying "`std.Io.Select` exists" is only precise if you mean the generic type factory `Select(Union)`

Use this layer when the problem is about spawned work, waiting, canceling, and collecting task results.

Read `concurrency.md` for details.

### 5. Synchronization and coordination

This includes the lower-level sync primitives.

#### Verified concrete top-level declarations

- `std.Io.Mutex`
- `std.Io.Condition`
- `std.Io.Event`
- `std.Io.RwLock`
- `std.Io.Semaphore`
- `std.Io.TypeErasedQueue`
- `std.Io.QueueClosedError`
- futex helpers: `futexWait`, `futexWaitTimeout`, `futexWaitUncancelable`, `futexWake`

#### Verified generated top-level declarations

- `std.Io.Queue(Elem)` — a typed queue **type factory function** built on `TypeErasedQueue`

Important distinction:
- `Group` and `Select(...)` are primarily task orchestration tools
- `Queue(Elem)` is a general coordination and communication primitive
- `TypeErasedQueue` is the untyped lower-level queue implementation underneath `Queue(Elem)`

Read `concurrency.md` for details.

### 6. Low-level operation layer

This is the infrastructure-facing submission layer:

- `std.Io.Operation`
- `std.Io.operate`
- `std.Io.operateTimeout`
- `std.Io.Batch`

Use it when you need explicit operation submission, completion iteration, or batch control.

Read `operations.md` for details.

### 7. Backends

At a high level, only a brief model matters:

- `std.Io.Threaded` is always exported as a concrete backend implementation.
- `std.Io.Evented` is a conditional alias, not a universally available backend.

In the current stdlib, `Evented` is defined only when fiber support is available. When it is available, it aliases a platform-specific backend:
- Linux: `std.Io.Uring`
- DragonFly BSD, FreeBSD, NetBSD, OpenBSD: `std.Io.Kqueue`
- Apple platforms (`macos`, `ios`, `tvos`, `watchos`, `visionos`, `driverkit`, `maccatalyst`): `std.Io.Dispatch`

If fiber support is unavailable, or if the target OS is outside those mappings, `std.Io.Evented` resolves to `void` rather than to a usable runtime type.

For most application and library code, backend choice should not matter. The main point of `std.Io` is to program against `io: std.Io` rather than against a concrete backend.

## How to think about the layering

A useful mental model is:

1. **Backend/runtime implementation** provides an `io: std.Io`.
2. **Resource/domain APIs** use `io` to perform filesystem, network, process, time, terminal, or randomness work.
3. **Stream interfaces** provide generic byte-oriented composition across files, sockets, and in-memory helpers.
4. **Task/sync abstractions** coordinate work, cancellation, and communication on top of the same runtime.
5. **Operation and batch APIs** expose lower-level control when higher-level abstractions are too coarse.

## Common mental-model mistakes

### Treating `std.Io` as only readers and writers

`Reader` and `Writer` are important, but they are only one part of the namespace.

### Treating `Reader` and `Writer` as resources

They are interfaces. Resources such as files and sockets often expose them, but are distinct from them.

### Overfocusing on backend choice in high-level code

Most code should reason about `io: std.Io`, not about `Threaded` vs `Evented` internals.

### Mixing task orchestration with communication primitives

- `Group` manages task lifetime as a set
- `Select(Union)` manages task results as a generated typed selector
- `Queue(Elem)` is general producer/consumer coordination
- `TypeErasedQueue` is the lower-level queue building block
