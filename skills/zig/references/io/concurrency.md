# Zig `std.Io` concurrency, cancellation, synchronization, and queues

## Scope

`std.Io` includes more than task spawning. The namespace also includes:

- task orchestration
- cancellation mechanics
- synchronization primitives
- queues and coordination
- futex-based waiting helpers

This page distinguishes between:
- verified top-level declarations exported directly from `std.Io`
- generated generic types such as `Future(Result)`, `Select(Union)`, and `Queue(Elem)`
- lower-level machinery such as `TypeErasedQueue`

## Async task model

### `io.async(...)`

Use `async` when you want to spawn work associated with a `Future(Result)`.

Conceptually:
- it creates a task
- the task result is awaited through a future
- cancellation is requested through the future

Source-level note:
- `std.Io.async(io, fn, args)` is a verified top-level function in `Io.zig`
- it returns `std.Io.Future(fn_return_type)`

### `io.concurrent(...)`

Use `concurrent` when the task must be assigned a real unit of concurrency.

Important behavior:
- it can fail with `error.ConcurrencyUnavailable`
- it is a stronger requirement than plain `async`

Rule of thumb:
- use `async` when opportunistic scheduling is acceptable
- use `concurrent` when you explicitly require concurrency

Source-level note:
- `std.Io.concurrent(io, fn, args)` is a verified top-level function in `Io.zig`
- it returns `ConcurrentError!Future(fn_return_type)`

## `Future(Result)`

A future is the result handle for one spawned task.

Taxonomy note:
- `std.Io.Future` is not a single concrete exported struct instance
- the public API is the generic top-level type factory `std.Io.Future(Result)`
- each instantiation produces a result-specific future type with embedded result storage

Key operations on the generated future type:
- `await(io)`
- `cancel(io)`

Practical notes:
- `cancel` requests cancellation; it does not mean the task has already stopped
- cancellation is observed at later cancellation points
- it is usually a bug to silently ignore `error.Canceled`
- both `await` and `cancel` are methods on the generated `Future(Result)` type, not free functions

## Groups and selects

### `Group`

`Group` is a verified top-level concrete struct in `std.Io`.

Use it when you want to:
- own a set of tasks
- await them as a whole
- cancel them as a whole

Important distinction:
- `Group` coordinates task lifetime
- `Group` does not itself provide a stream of typed task results

Relevant API shape:
- `Group.async(...)`
- `Group.concurrent(...)`
- `Group.await(io)`
- `Group.cancel(io)`

### `Select(Union)`

`Select` is a verified top-level generic type factory in `std.Io`.

Taxonomy note:
- `std.Io.Select` is not a single monomorphic concrete type
- the public API is `std.Io.Select(Union)` where `Union` is a tagged union type
- each instantiation returns a struct that owns a `Group` plus a typed `Queue(Union)`

Use it when you want to:
- spawn multiple tasks
- receive whichever result completes next
- model results as a tagged union

This matches the source implementation: `Select(Union)` wraps task spawning with `Group` and result delivery through `Queue(Union)`.

Important implication:
- `Select` is not merely a loose concept layered above `Group`
- it is an actual exported generated type with concrete methods once instantiated

### `Group` vs `Select(Union)`

- `Group` = manage many tasks as a set
- `Select(Union)` = receive task results as they complete

If you care only that tasks finish or cancel together, use `Group`.
If you care about collecting whichever result arrives next, use `Select(Union)`.

## Cancellation model

### `error.Canceled`

Cancellation is part of the runtime model, not an afterthought.
A task typically observes cancellation at a cancellation point, meaning a call into a cancelable `Io` operation.

### `recancel(io)`

Use this when cancellation was observed and you need to re-arm it so the next cancellation point also reports `error.Canceled`.

### `CancelProtection`

`CancelProtection` is a verified top-level enum in `std.Io`.
It controls whether cancellation points are currently allowed to surface `error.Canceled`.

States:
- `.unblocked`
- `.blocked`

### `swapCancelProtection(io, new)`

Use this to temporarily block or restore cancellation signaling inside a critical region.

### `checkCancel(io)`

This is a pure cancellation point.
Use it mostly in long-running CPU-bound work when the task otherwise does little or no I/O.

## Synchronization primitives

### `Mutex`

`Mutex` is a verified top-level concrete type.

Use `Mutex` for mutual exclusion around a critical section.

Relevant operations:
- `tryLock()`
- `lock(io)`
- `lockUncancelable(io)`
- `unlock(io)`

### `Condition`

`Condition` is a verified top-level concrete type.

Use `Condition` with a mutex for wait/signal style coordination.

Relevant operations:
- `wait(io, mutex)`
- `waitUncancelable(io, mutex)`
- `signal(io)`
- `broadcast(io)`

### `Event`

`Event` is a verified top-level concrete type.

Use `Event` for a logical flag with wait-until-set semantics.

Relevant operations:
- `isSet()`
- `wait(io)`
- `waitUncancelable(io)`
- `waitTimeout(io, timeout)`
- `set(io)`
- `reset()`

### `RwLock`

`RwLock` is a verified top-level concrete type imported from `Io/RwLock.zig`.
Use it when you need shared-vs-exclusive access coordination.

### `Semaphore`

`Semaphore` is a verified top-level concrete type imported from `Io/Semaphore.zig`.
Use it for counting-permit style coordination.

## Futex helpers

These are the low-level waiting primitives used by higher-level synchronization objects and are also directly exposed:

- `futexWait`
- `futexWaitTimeout`
- `futexWaitUncancelable`
- `futexWake`

Use them only when you need explicit low-level waiting behavior.
For many applications, `Mutex`, `Condition`, and `Event` are the better entrypoints.

## Queues

### `Queue(Elem)`

`Queue` is a verified top-level generic type factory.

Taxonomy note:
- `std.Io.Queue` is not a single concrete queue type
- the public API is `std.Io.Queue(Elem)`
- each instantiation returns a typed producer/consumer queue struct backed by `TypeErasedQueue`

Use it when you need:
- bounded buffered communication
- producer/consumer handoff
- close semantics
- cancelable or uncancelable put/get operations

### `TypeErasedQueue`

`TypeErasedQueue` is the verified top-level concrete lower-level queue implementation.
It matters mostly when reasoning about internals or lower-level generic queue behavior.

### Queue close semantics

A queue has a distinct closed state.
Practical consequence:
- puts fail with `error.Closed` once closed
- existing queued data is still retrieved before closure is reported to getters

### Partial progress and cancellation

Queue operations can make partial progress before cancellation is reported.
That means:
- cancellation and "no work happened" are not always equivalent
- callers must reason about partial transfer counts carefully

## Queue vs `Group` vs `Select(Union)`

These are related but not the same class of thing.

### `Queue(Elem)`
- general communication and coordination primitive
- producer/consumer buffer
- not inherently about spawned tasks
- generated typed wrapper over `TypeErasedQueue`

### `Group`
- task ownership and lifecycle primitive
- await/cancel many tasks as a unit
- concrete top-level struct

### `Select(Union)`
- result-collection primitive over spawned tasks
- generated typed wrapper that combines `Group` and `Queue(Union)`
- not just documentation shorthand; it is a real exported generic constructor in `Io.zig`

A useful rule:
- if you are moving values between producers and consumers, think `Queue(Elem)`
- if you are managing task lifetime, think `Group`
- if you are awaiting whichever task result completes next, think `Select(Union)`

## Choosing the right abstraction

Use:
- `Future(Result)` for one spawned task result
- `Group` for many tasks treated as one lifecycle set
- `Select(Union)` for next-result-wins task collection
- `Queue(Elem)` for producer/consumer coordination
- `Mutex` / `Condition` / `Event` / `RwLock` / `Semaphore` for explicit synchronization
- futex helpers only for specialized low-level control

## Related docs

- `model.md` — namespace taxonomy
- `operations.md` — lower-level operation batching, distinct from task orchestration
- `recipes.md` — usage examples
- `gotchas-and-patterns.md` — common mistakes and working rules
