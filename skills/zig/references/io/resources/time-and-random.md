# Zig `std.Io` time and randomness

## Why these live here

Time and randomness are part of the runtime-facing `std.Io` surface.
They are not separate from the `Io` model.

## Clocks

`std.Io.Clock` describes clock sources available through the runtime.

The local stdlib exposes clock kinds including:
- `real`
- `awake`
- `boot`
- `cpu_process`
- `cpu_thread`

Useful operations include:
- `clock.now(io)`
- `clock.resolution(io)`

## Time values

`std.Io` includes:
- `Timestamp`
- `Duration`
- clock-associated `Clock.Timestamp`
- clock-associated `Clock.Duration`

These give the time model enough structure to talk about:
- relative durations
- absolute timestamps
- clock-associated deadlines

## Timeouts and sleep

`std.Io.Timeout` expresses timeout intent using:
- `.none`
- `.duration`
- `.deadline`

Useful operations include:
- `timeout.sleep(io)`
- `io.sleep(duration, clock)`
- waiting on timestamps or durations associated with a clock

Practical rule:
- use durations for relative waits
- use deadlines or timestamps when the task naturally wants an absolute target

## Randomness

The runtime also exposes:
- `random(io, buffer)`
- `randomSecure(io, buffer)`

High-level distinction:
- `random` is general runtime randomness
- `randomSecure` is the secure/entropy-sensitive variant and can fail with entropy-related errors

## Practical guidance

- treat timeouts and clocks as part of the same runtime model as cancellation and waiting
- use only the amount of time modeling the task actually needs
- do not spin up a separate conceptual system for time when a small `Timeout` or `Duration` is sufficient

## Related docs

- `../resources.md` — resource overview
- `../concurrency.md` — waiting and cancellation context
- `../gotchas-and-patterns.md` — cross-cutting guidance
