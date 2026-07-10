# Zig `std.Io` terminal and stderr coordination

## `std.Io.Terminal`

`std.Io.Terminal` is the terminal-focused abstraction in the namespace.

It is relevant for:
- terminal mode detection and configuration
- color-aware output
- terminal-specific behavior rather than generic byte output alone

## Stderr coordination

The runtime exposes:
- `lockStderr(io, buffer, terminal_mode)`
- `tryLockStderr(io, buffer, terminal_mode)`
- `unlockStderr(io)`

This is for coordinated stderr output, especially when threaded or concurrent output ordering matters.

## Why this exists

Generic output helpers are not enough when:
- multiple tasks may write to stderr concurrently
- terminal-aware behavior matters
- output ordering and grouping need coordination

## Runtime/process adjacency

Although these functions are usually discussed as terminal-output helpers, the local `Io.VTable` places them immediately after process-executable hooks:
- `processExecutableOpen`
- `processExecutablePath`
- `lockStderr`
- `tryLockStderr`
- `unlockStderr`

That does not make stderr locking a process API in the everyday sense, but it does show that `std.Io` treats it as part of the same runtime-coordination surface.

Practical implication:
- document stderr locking under terminal concerns
- also remember that it belongs to the broader process/runtime-adjacent taxonomy

## Relation to `std.debug.print`

`std.debug.print` is intentionally separate from ordinary application `init.io` output paths.

Practical implication:
- do not assume strict ordering between debug output and application output unless you coordinate explicitly

## Practical guidance

- use terminal abstractions when terminal behavior actually matters
- use stderr locking when output from multiple tasks or threads must stay coherent
- do not overcomplicate ordinary single-writer CLI output with terminal coordination unless needed
- if you are mapping the namespace, cross-reference process/runtime docs so the vtable placement is not surprising

## Related docs

- `../resources.md` — resource overview
- `process.md` — runtime/process adjacency and executable helpers
- `../gotchas-and-patterns.md` — ordering and output pitfalls
