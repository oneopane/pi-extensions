# Zig `std.Io` streams

## What `Reader` and `Writer` are

`std.Io.Reader` and `std.Io.Writer` are concrete vtable-backed stream structs with caller-supplied buffering.

They are best understood in two complementary ways:
- as concrete values with internal state such as `vtable`, `buffer`, and cursor fields
- as reusable stream interfaces that generic code can accept via `*std.Io.Reader` or `*std.Io.Writer`

They are not:
- resource modules
- file handles
- socket handles
- directory handles

In the stdlib sources, `Reader` stores `vtable`, `buffer`, `seek`, and `end`, while `Writer` stores `vtable`, `buffer`, and `end`. That is why these types behave like interface values with state, not like purely abstract traits.

## `std.Io.Reader`

`Reader` is a concrete input stream struct whose behavior is dispatched through its `VTable` and whose buffered state lives in the struct itself.

Practical properties:
- it tracks buffered bytes in `buffer[seek..end]`
- `seek` and `end` are part of the public struct state, so buffering is explicit rather than hidden behind an opaque implementation
- many helper methods such as `peek`, `peekGreedy`, `take`, and delimiter helpers return slices that alias that internal buffer
- the core primitive is `stream`, which pumps bytes into a `*std.Io.Writer`
- custom reader implementations plug behavior into `Reader.VTable`, especially `stream`, and optionally override hooks such as `discard`, `readVec`, and `rebase`

Important semantic point:
- for `Reader.stream`, end-of-stream is signaled by `error.EndOfStream`
- a returned byte count of `0` is not itself the EOF signal
- the same “0 does not mean EOF” rule also appears on lower-level reader hooks such as `VTable.stream`, `discard`, `readVec`, and `fillMore`

Useful reader operations include:
- `stream`
- `streamRemaining`
- `allocRemaining`
- `peek`
- `take`
- `takeDelimiterExclusive`
- `readSliceAll`
- `readVec`
- `discard*` helpers
- `limited(...)`

## `std.Io.Writer`

`Writer` is a concrete output stream struct whose behavior is dispatched through its `VTable` and whose buffered state lives in the struct itself.

Practical properties:
- it buffers bytes in `buffer[0..end]`
- `end` is tracked directly on the struct, so buffered output state is explicit
- its core primitive is `drain`
- custom writer implementations plug behavior into `Writer.VTable`, especially `drain`, and may also provide `sendFile`, `flush`, and `rebase`
- generic helpers such as `writeAll` and `print` are usually preferable to short-write handling
- buffered writers often require explicit flushing

Useful writer operations include:
- `write`
- `writeAll`
- `print`
- `flush`
- `writeVec`
- `sendFile`
- `writableSlice*` helpers

## Wrapper plus `.interface` pattern

Most real endpoints follow this pattern:

1. a concrete wrapper holds resource-specific state and diagnostics
2. the wrapper embeds or exposes a concrete `Reader` or `Writer` stream struct
3. generic code works on that stream value or via a pointer such as `*std.Io.Reader` or `*std.Io.Writer`

This is why “interface” is still a useful mental model: callers usually program against the stream struct’s generic methods and vtable contract rather than against a specific file or socket type.

Examples:
- `std.Io.File.Reader`
- `std.Io.File.Writer`
- `std.Io.net.Stream.Reader`
- `std.Io.net.Stream.Writer`

Example shape:

```zig
var stdout = std.Io.File.stdout().writer(io, &buf);
try stdout.interface.print("hello\n", .{});
try stdout.flush();
```

Why wrappers exist:
- they keep extra diagnostics such as `err`, `seek_err`, or `write_file_err`
- they preserve resource-specific state such as file position or mode
- their helpers often translate generic interface errors into richer underlying error sets

Practical rule:
- if you have the wrapper, prefer wrapper helpers such as `flush()` when you want the real underlying errors
- use `writer.interface` or `*std.Io.Writer` when you want generic stream composition

## Generic interface errors vs wrapper diagnostics

The generic interface error sets are intentionally small.

Examples:
- reader side often reports `error.ReadFailed` or `error.EndOfStream`
- writer side often reports `error.WriteFailed`

The real underlying error often lives on the wrapper.

Practical examples:
- prefer `file_writer.flush()` over `file_writer.interface.flush()` when possible; `std.Io.File.Writer.flush()` maps generic `error.WriteFailed` back to the stored underlying error
- when a reader method returns `error.ReadFailed`, consult wrapper state such as `reader.err` if the wrapper provides it
- file writers may also keep separate state such as `write_file_err` for `sendFile` failures

## Limits and bounded reading

`std.Io.Limit` is first-class in the modern API.

Common values:
- `.unlimited`
- `.nothing`
- `std.Io.Limit.limited(n)`
- `std.Io.Limit.limited64(n)`

Use limits whenever reading from:
- stdin
- the network
- unknown-size files
- untrusted sources

Practical rule:
- bound reads close to the source

## In-memory readers and writers

Common in-memory helpers include:

### Readers
- `std.Io.Reader.fixed(bytes)`

Good fit for:
- parsing from byte slices
- tests
- in-memory protocols

### Writers
- `std.Io.Writer.fixed(buf)`
- `std.Io.Writer.Allocating`
- `std.Io.Writer.Discarding`
- `std.Io.Writer.Hashed`
- `std.Io.Writer.Hashing`

Good fits:
- fixed writer: formatting into caller-owned buffers
- allocating writer: building owned strings or messages
- discarding writer: sinks, counting, benchmarking
- hashed/hashing: hashing while writing or hashing streamed bytes

## Adapters

Useful adapter patterns include:
- limited readers via `reader.limited(...)`
- custom writers that wrap another `*std.Io.Writer`
- hashing or counting writers

Rule of thumb:
- prefer narrow helper signatures that accept exactly the capability needed
- `*std.Io.Writer` is often the right helper parameter when the helper only writes bytes
- keep the concrete wrapper when you need richer errors or resource-specific operations

## Common patterns

### Create top-level wrappers once and pass interfaces downward

```zig
fn printUsage(w: *std.Io.Writer) !void {
    try w.writeAll("usage: ...\n");
}
```

### Use aliased reader slices immediately

Many reader APIs return slices that alias the reader buffer.
This is explicitly true for `peek`, `peekGreedy`, `take`, and the delimiter helpers.
Do not hold those slices across later `peek`/`take`/`fill`-style operations unless you copy them.

### Flush buffered writers explicitly

Typical pattern:

```zig
defer stdout.flush() catch {};
```

### Prefer high-level helpers first

Usually prefer:
- `writeAll`
- `print`
- `streamRemaining`
- `allocRemaining`

Only drop to lower-level operations when you specifically need that control.

## Related docs

- `resources.md` — resource modules that expose readers and writers
- `concurrency.md` — queues and task coordination, which are separate from streams
- `recipes.md` — worked examples
- `gotchas-and-patterns.md` — common mistakes
