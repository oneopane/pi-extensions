# Zig `std.Io` gotchas and recommended patterns

## Stream gotchas

### 1. Forgetting to flush buffered writers

Buffered bytes may still be sitting in user-space memory.

Copy this pattern when using buffered file or stream writers:

```zig
defer stdout.flush() catch {};
```

### 2. Calling `writer.interface.flush()` when you want the real error

- `writer.interface.flush()` can only return a generic write failure
- wrapper helpers such as `writer.flush()` can translate to richer underlying errors

If you have a concrete wrapper, prefer its helper.

### 3. Copying `Reader` or `Writer` values casually

These structs contain mutable buffer state and are often meant to be passed by pointer.

- good: `fn f(w: *std.Io.Writer) !void { ... }`
- risky: `fn f(w: std.Io.Writer) !void { ... }`

### 4. Holding reader-returned slices across later reads

Many reader helpers return slices that alias the internal reader buffer.

- use them immediately
- copy them if they must outlive the next read

### 5. Treating `0` bytes as EOF in stream operations

For `Reader.stream`, EOF is `error.EndOfStream`, not a `0` byte count.

### 6. Using delimiter or peek APIs with buffers that are too small

Functions such as `takeDelimiterExclusive` and `peek` depend on adequate buffer capacity.

## Resource gotchas

### 7. Treating `Reader` and `Writer` as resources

They are generic stream interfaces, not resource modules.
Files, directories, sockets, and terminal facilities are different categories.

### 8. Leaving reads unbounded

When input size is unknown or untrusted, use `std.Io.Limit` close to the source.

### 9. Mixing positional and streaming assumptions carelessly

Use direct file methods when the task is naturally positional.
Use wrappers and stream interfaces when the task is naturally streaming.

### 10. Ignoring wrapper-specific diagnostics

If a generic interface reports `error.ReadFailed` or `error.WriteFailed`, the useful underlying error may live on the wrapper.

## Concurrency and cancellation gotchas

### 11. Misunderstanding cancellation points

Cancellation is typically observed at cancelable `Io` calls.
If a task is CPU-bound and does not touch cancelable I/O, cancellation may not be noticed until you introduce or reach a cancellation point.

### 12. Using `Group` when you really need result selection

`Group` coordinates task lifetime. It is not a typed result stream.
If you need whichever task result completes next, prefer `Select`.

### 13. Using `Select` when the real primitive is a queue

If the problem is producer/consumer communication, use `Queue`.
`Select` is for task result collection, not general message passing.

### 14. Confusing queue closure with task completion

A closed queue means no more puts succeed, but it is not the same thing as “all related work is complete.”

### 15. Ignoring partial progress on cancelable queue operations

Queue puts and gets may make partial progress before cancellation is reported.
Do not assume cancellation always means nothing happened.

## Synchronization gotchas

### 16. Forgetting the cancelable vs uncancelable distinction

Many waits come in both forms.
Choose intentionally based on whether the blocked region should observe cancellation.

### 17. Using condition variables without clear mutex discipline

A `Condition` is not a standalone signaling primitive. Its correct use depends on a disciplined mutex protocol.

### 18. Reaching for futex helpers too early

Futex helpers exist, but many tasks should start with `Mutex`, `Condition`, or `Event` instead.

## Low-level operation gotchas

### 19. Dropping to `Operation` and `Batch` too early

The low-level operation layer is powerful, but higher-level stream or task abstractions are often clearer and safer.

### 20. Thinking about backend specifics too early in high-level code

The point of `std.Io` is usually to program against `io: std.Io`, not against backend-specific details.

## Recommended working patterns

### Thread `io: std.Io` through APIs

- application entrypoints should obtain `io` from `std.process.Init`
- library helpers should accept `io: std.Io` explicitly when they perform real runtime or resource work

### Keep helper signatures narrow

Pass exactly the capability needed:
- `std.mem.Allocator`
- `std.Io`
- `*std.Io.Reader`
- `*std.Io.Writer`
- concrete wrappers when richer behavior is required

### Choose the highest-level abstraction that fits

Prefer, in order:
- resource helpers and stream wrappers
- `Reader` / `Writer` composition
- `Future` / `Group` / `Select` for task orchestration
- sync primitives and queues when explicit coordination is required
- `Operation` / `Batch` only when explicit low-level control is justified

### Separate setup, work, and cleanup

A good pattern is:
1. acquire/configure resources
2. perform the computation or transfer
3. flush/close/report diagnostics

### Bound reads near the source

Do not defer size safety until later pipeline stages.

## Final sanity checks

Before shipping a `std.Io` change, verify:
- the code is using the correct local Zig version
- the code is using the right category of abstraction: resource, stream, task, queue, sync, or low-level operation
- flush behavior is correct for buffered writers
- reads are bounded when input size is unknown
- aliased reader slices do not outlive the next read
- generic interface errors are translated back to wrapper diagnostics where needed
- task coordination uses `Group`, `Select`, or `Queue` intentionally rather than interchangeably
