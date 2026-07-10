# Zig `std.Io` networking

## Scope

This page covers the networking-facing part of `std.Io`, centered on `std.Io.net`.

At a high level, the namespace includes:
- address types
- sockets
- streams
- servers
- hostname lookup helpers

## High-level map of `std.Io.net`

Important pieces visible in the local stdlib include:
- `HostName`
- `Protocol`
- `IpAddress`, `Ip4Address`, `Ip6Address`
- `UnixAddress`
- `Interface`
- `Socket`
- `Stream`
- `Server`

This is broader than only stream reader/writer wrappers.

## Address types

The networking layer includes concrete address types for:
- IPv4
- IPv6
- Unix-domain sockets where supported
- interface-related address and naming helpers

Use address-level APIs when you need explicit bind, listen, connect, or protocol control.

## `Socket`

`Socket` is the lower-level networking handle abstraction.

Conceptually it covers:
- creating sockets
- binding
- listening
- connecting
- send and receive operations
- shutdown and close

Use this level when you need more explicit networking control.

## `Stream`

`net.Stream` is the stream-oriented socket abstraction.

This is the networking layer most analogous to file stream wrappers.
It exposes reader and writer wrappers such as:
- `net.Stream.Reader`
- `net.Stream.Writer`

These wrappers integrate with the generic `std.Io.Reader` and `std.Io.Writer` model.

Use this level when:
- the connection is naturally stream-oriented
- generic reader/writer composition is useful

## `Server`

`Server` represents the listening/accept side of network services.

Think of it as the layer that coordinates:
- listen setup
- accept behavior
- accepted connection handoff into sockets or streams

## Hostname and lookup helpers

The networking layer also includes hostname-related facilities.

Use these when you need:
- hostname validation
- lookup
- connect-by-name workflows

## Choosing the right level

A practical rule:

- use address and socket APIs when you need explicit networking control
- use stream wrappers when the workload is naturally byte-stream oriented
- use generic `*std.Io.Reader` and `*std.Io.Writer` helper signatures when the helper should work across files and sockets

## Relationship to `io: std.Io`

Networking operations still route through the same runtime model.
That means:
- the concrete backend may differ
- high-level code still usually reasons about `io: std.Io`
- socket and stream behavior remains part of the same broader `std.Io` namespace

## Related docs

- `../streams.md` — generic stream interfaces and wrapper patterns
- `../resources.md` — resource overview
- `../concurrency.md` — task and coordination primitives often used with long-lived network code
