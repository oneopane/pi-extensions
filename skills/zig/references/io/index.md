# Zig `std.Io` reference map

This section documents modern Zig `std.Io` as a unified runtime interface for stream I/O, resource operations, concurrency, synchronization, time, randomness, and low-level operation batching.

Validated against the local Zig toolchain:
- Zig version: `0.16.0-dev.2979+e93834410`
- Primary source of truth: local stdlib source under `lib/std/Io.zig` and `lib/std/Io/*`

## Read this section when you need to...

- understand the namespace shape and mental model: read `model.md`
- work with `Reader`, `Writer`, wrappers, limits, and adapters: read `streams.md`
- work with tasks, cancellation, queues, or sync primitives: read `concurrency.md`
- work with files, dirs, networking, process, time, randomness, terminal, or stderr: read `resources.md`
- work at the low-level operation and batch layer: read `operations.md`
- copy working examples: read `recipes.md`
- avoid common mistakes and align with recommended patterns: read `gotchas-and-patterns.md`
- verify details against source: read `reference-links.md`

## Suggested workflow

1. Read `model.md`.
2. Jump to the most relevant focused doc.
3. If the task is resource-specific, read the relevant deep dive under `resources/`.
4. Copy or adapt a pattern from `recipes.md`.
5. Scan `gotchas-and-patterns.md` before finalizing.
6. If the API is version-sensitive, verify with `reference-links.md`.

## Deep dives

- `resources/files-and-dirs.md`
- `resources/networking.md`
- `resources/process.md`
- `resources/time-and-random.md`
- `resources/terminal-and-stderr.md`
