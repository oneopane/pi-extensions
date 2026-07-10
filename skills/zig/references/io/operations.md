# Zig `std.Io` low-level operations and batching

## What this layer is for

`std.Io` has a lower-level submission layer below `Future`, `Group`, and `Select`.

That layer is built around:
- `std.Io.Operation`
- `std.Io.operate`
- `std.Io.operateTimeout`
- `std.Io.Batch`

Use it when you need explicit control over operation submission and completion handling.

## `Operation`

`Operation` is a tagged union representing one low-level operation.

From the local stdlib (`std/Io.zig`), the current `Operation` tags are exactly:
- `file_read_streaming`
- `file_write_streaming`
- `device_io_control`
- `net_receive`

Those are not just broad categories; they are the complete current operation surface exposed by `std.Io.Operation.Tag`.

Each tag has a corresponding payload type and result type:
- `file_read_streaming: Operation.FileReadStreaming` → `Operation.FileReadStreaming.Result`
- `file_write_streaming: Operation.FileWriteStreaming` → `Operation.FileWriteStreaming.Result`
- `device_io_control: Operation.DeviceIoControl` → platform-specific `Operation.DeviceIoControl.Result`
- `net_receive: Operation.NetReceive` → `Operation.NetReceive.Result`

`Operation.Result` is itself synthesized as a tagged union over those per-tag result types, so low-level submission code works with explicit operation values and explicit completion values.

The important idea is still the abstraction:
- one explicit operation value
- one explicit result value
- a lower-level interface than stream wrappers or task helpers

But in the current stdlib, the exact list is small and concrete, so it is useful to name it precisely.

## `operate(io, operation)`

Use `operate` when you want to perform a single operation directly through the runtime.

This is the simplest entrypoint into the low-level operation layer.

## `operateTimeout(io, operation, timeout)`

Use `operateTimeout` when you want a single low-level operation with timeout handling.

This is a thin convenience layer over a one-element batch.

## `Batch`

`Batch` groups multiple submitted operations together.

Main ideas:
- you provide preallocated storage
- you add `std.Io.Operation` values into the batch
- you await completions
- you iterate completed `Operation.Result` values explicitly
- you may cancel pending operations

In the current stdlib, this means `Batch` is a batching primitive for exactly four low-level operation tags, not a general catch-all for every `std.Io` file/network/process action.

Important methods:
- `init(storage)`
- `add(operation)`
- `addAt(index, operation)`
- `awaitAsync(io)`
- `awaitConcurrent(io, timeout)`
- `next()`
- `cancel(io)`

## `Batch` vs `Group` and `Select`

These layers solve different problems.

### `Batch`
- low-level operation submission
- explicit completion iteration
- closer to backend/runtime capabilities

### `Group`
- task lifetime coordination
- await/cancel many tasks as a set

### `Select`
- await whichever task result completes next
- higher-level than batch operations

Rule of thumb:
- if you are reasoning in terms of tasks and task results, prefer `Future`, `Group`, or `Select`
- if you are reasoning in terms of submitted operations and completions, use `Batch`

## When to use this layer

Good fits:
- infrastructure-level code
- explicit batching
- completion-driven control flow
- situations where stream wrappers are too high-level
- situations where you want tighter control around evented backends

## When not to use this layer

Poor fits:
- ordinary CLI output
- normal file read/write helpers
- straightforward stream composition
- cases where `Reader`, `Writer`, `Future`, `Group`, or `Select` already express the task clearly

## Practical guidance

- start with stream wrappers and higher-level task abstractions first
- drop to `Operation` and `Batch` only when the task clearly benefits from explicit submission/completion control
- keep the abstraction boundary clear in review notes when a change introduces this layer

## Related docs

- `model.md` — namespace taxonomy
- `concurrency.md` — higher-level task orchestration
- `resources.md` — resource-facing wrappers and APIs
