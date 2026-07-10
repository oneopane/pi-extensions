# Zig `std.Io` files and directories

## Scope

This page covers the filesystem-facing resource APIs in `std.Io`:

- `std.Io.Dir`
- `std.Io.File`
- file and directory wrappers
- metadata and path operations
- memory maps
- atomic file workflows

## `Dir`

`std.Io.Dir` is the directory-relative filesystem handle and entrypoint.

Common responsibilities:
- open subdirectories
- open or create files relative to a directory
- access checks
- directory iteration and walking
- path, stat, link, rename, and delete operations

Typical entrypoint:

```zig
const cwd: std.Io.Dir = .cwd();
```

Practical rule:
- prefer directory-relative operations when it matches the surrounding code; they keep filesystem work explicit and scoped

## `File`

`std.Io.File` is the main file handle abstraction.

Common sources:
- `Dir.openFile(...)`
- `Dir.createFile(...)`
- `std.Io.File.stdin()`
- `std.Io.File.stdout()`
- `std.Io.File.stderr()`

Common responsibilities:
- stat and metadata queries
- sync and close
- length and truncation
- permissions and ownership
- timestamps
- locks
- real-path and hard-link operations

## Reading and writing

`File` supports both direct file operations and wrapper-based streaming.

### Direct file operations

Examples include:
- positional reads and writes
- streaming reads and writes
- direct sync and seek operations

### Wrapper-based stream operations

Files can produce wrappers such as:
- `file.reader(io, buffer)`
- `file.writer(io, buffer)`

These wrappers expose generic interfaces via `.interface` and preserve richer file-specific state and diagnostics.

Practical rule:
- use wrappers for buffered stream composition
- use direct file methods when the task is naturally positional or metadata-oriented

## File helpers at the directory layer

Useful directory helpers include operations such as:
- `readFile`
- `readFileAlloc`
- `writeFile`
- copy/update helpers
- path creation helpers

These are often the most convenient starting points for common filesystem tasks.

## Directory iteration and walking

`Dir` includes support for:
- plain iteration
- walking
- selective walking

Use these when traversing a subtree or enumerating entries rather than manually building path strings.

## Metadata and path operations

The filesystem layer also includes:
- `stat`
- `realPath`
- permissions
- ownership
- timestamps
- rename
- hard links
- symlinks
- delete operations
- tree deletion

This is one reason `std.Io` should not be thought of as only stream I/O.

## Memory maps

`std.Io.File.MemoryMap` is the memory-mapped file facility.

In the local `Io.VTable`, mapped files are first-class filesystem operations with dedicated hooks:
- `fileMemoryMapCreate`
- `fileMemoryMapDestroy`
- `fileMemoryMapSetLength`
- `fileMemoryMapRead`
- `fileMemoryMapWrite`

That means memory mapping is not just an incidental helper on `File`; it is part of the core resource taxonomy that backend implementations must account for.

Good fit when:
- the workload benefits from mapped-file access
- a large file is naturally treated as memory
- the cost/semantics of mapping match the use case

It is not the default starting point for ordinary file streaming code.

## Atomic file workflows

`std.Io.File.Atomic` supports atomic replacement-style file workflows.

Good fit when:
- writing config/state snapshots
- replacing files safely
- staging and swapping in a finished file

## Files and streams

Important distinction:
- `File` is the resource handle
- `File.Reader` and `File.Writer` are wrappers around that resource
- `std.Io.Reader` and `std.Io.Writer` are the generic stream interfaces used by those wrappers
- `File.MemoryMap` is a file-backed memory resource with its own lifecycle, not a `Reader`/`Writer` substitute

## Practical guidance

- prefer bounded reads for unknown-size or untrusted inputs
- choose directory-relative APIs when possible
- prefer wrappers for generic stream work and direct file methods for positional or metadata-focused work
- reserve memory maps for workloads that benefit from mapped access semantics rather than ordinary streaming
- keep resource acquisition, use, and cleanup explicit

## Related docs

- `../streams.md` — generic `Reader` and `Writer`
- `../recipes.md` — common file and stdio examples
- `../gotchas-and-patterns.md` — flush, limits, aliasing, and related pitfalls
- `process.md` — process/runtime adjacency for executable lookup and stderr coordination
