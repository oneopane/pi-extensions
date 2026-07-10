---
name: zig
description: Use when planning, implementing, refactoring, reviewing, or debugging Zig code, especially when working with current Zig stdlib APIs, modern std.Io patterns, allocators, build.zig, tests, comptime/generics, or interface and dispatch decisions.
---

# Zig

This skill is a directory and routing guide.

Use `SKILL.md` only to find the right reference file(s) for the task at hand. Keep the skill file short, and put substantive guidance in the referenced files instead of here.

## How to use this skill

1. Check the repo's Zig version, build entrypoints, and local conventions first.
2. Identify the task topic.
3. Read only the most relevant reference file(s) below.
4. Prefer local code and current stdlib source over older external examples; use local documentation tooling when available.
5. If a topic is missing, add or extend a reference file rather than expanding `SKILL.md`.

## Reference directory

### I/O and `std.Io`
- `references/io/index.md` — entrypoint for modern Zig `std.Io` guidance; start here for I/O work.
- `references/io/model.md` — namespace map and mental model: core runtime, streams, resources, concurrency, sync, operations, and brief backend context.
- `references/io/streams.md` — `Reader`, `Writer`, wrappers, `.interface`, limits, adapters, and in-memory stream helpers.
- `references/io/concurrency.md` — futures, groups, selects, cancellation, sync primitives, futex helpers, and queues.
- `references/io/resources.md` — overview of files, dirs, networking, process, time, randomness, terminal, and stderr coordination.
  - `references/io/resources/files-and-dirs.md` — file and directory handles, wrappers, metadata/path operations, memory maps, and atomic files.
  - `references/io/resources/networking.md` — addresses, sockets, streams, servers, and hostname lookup.
  - `references/io/resources/process.md` — `std.process.Init`, path/current-dir operations, spawn/replace, and child control.
  - `references/io/resources/time-and-random.md` — clocks, timestamps, durations, timeouts, sleep, and randomness.
  - `references/io/resources/terminal-and-stderr.md` — terminal abstractions and coordinated stderr output.
- `references/io/operations.md` — low-level `Operation`, `operate`, `operateTimeout`, and `Batch` guidance.
- `references/io/recipes.md` — copy/paste-oriented examples across streams, resources, and coordination.
- `references/io/gotchas-and-patterns.md` — common mistakes and recommended patterns.
- `references/io/reference-links.md` — local stdlib source entrypoints and symbol checklist.

### Allocators and ownership
- `references/allocators/index.md` — allocator entrypoint; start here for memory-management questions.
- `references/allocators/choosing-an-allocator.md` — how to choose allocator strategies by use case.
- `references/allocators/common-patterns.md` — recurring allocator usage patterns.
- `references/allocators/ownership-and-lifetimes.md` — ownership, lifetimes, frees, and API contracts.
- `references/allocators/testing-and-oom.md` — OOM-path testing and allocator-related validation.

### Testing and fuzzing
- `references/testing/index.md` — testing entrypoint; start here for test strategy.
- `references/testing/unit-test-basics.md` — standard unit-test structure and conventions.
- `references/testing/test-design-guidelines.md` — what to test and how to shape tests.
- `references/testing/tmpdir-and-filesystem.md` — temp directories and filesystem test patterns.
- `references/testing/allocation-failure-testing.md` — allocation-failure and OOM-path testing.
- `references/testing/fuzzing.md` — current fuzz workflow with `std.testing.fuzz` and bounded `zig build test --fuzz=...` runs.

### Build system and project wiring
- `references/build-zig/index.md` — build-system entrypoint; start here for `build.zig` work.
- `references/build-zig/minimal-executable.md` — minimal executable setup.
- `references/build-zig/run-and-test-steps.md` — run/test steps and common build workflows.
- `references/build-zig/modules-and-imports.md` — modules, imports, and project organization.
- `references/build-zig/c-interop.md` — C interop in modern `std.Build`.

### Development workflows
- `references/dev-workflows/index.md` — development-workflow entrypoint.
- `references/dev-workflows/fast-feedback.md` — fast local iteration loops.
- `references/dev-workflows/build-diagnostics.md` — diagnosing build failures and reading build output.
- `references/dev-workflows/incremental-compilation.md` — current incremental-compilation caveats and usage.
- `references/dev-workflows/watch-fuzz-webui.md` — watch mode, fuzz/web UI, and related workflows.

### Performance and optimization
- `references/performance/index.md` — performance entrypoint; start here for measurement and tuning work.
- `references/performance/benchmarking.md` — benchmark setup, smoke-vs-real modes, and result interpretation.
- `references/performance/optimization.md` — profiling, tracing, bottleneck analysis, and optimization patterns.

### Tradeoffs and deeper analysis
- `references/tradeoffs/index.md` — tradeoff entrypoint; read when style defaults are not enough.
- `references/tradeoffs/api.md` — deeper API-family, abstraction, dispatch, and managed-vs-unmanaged tradeoffs.
- `references/tradeoffs/data-oriented-design.md` — dense layouts, field locality, handles, and scale-driven representation choices.
- `references/tradeoffs/hot-and-cold-splitting.md` — separating hot and cold fields or code paths.
- `references/tradeoffs/compact-encodings.md` — compact encodings, flags, handles, and common-case special representations.
- `references/tradeoffs/large-union-representations.md` — alternatives to large tagged-union-heavy designs at scale.
- `references/tradeoffs/architecture-review-checklist.md` — review checklist for architecture and complexity tradeoffs.

### Style and idioms
- `references/style/index.md` — style entrypoint.
- `references/style/surface.md` — naming, readability, comments, docs, and test naming.
- `references/style/api.md` — API shape, ownership, capability width, allocation visibility, and method-vs-function defaults.
- `references/style/errors.md` — precise error sets, boundary translation, cleanup, and error-path documentation/testing.
- `references/style/organization.md` — module roots, focused submodules, public/private boundaries, and test placement.
- `references/style/data.md` — plain-vs-dense data layouts, bit sets, `MultiArrayList`, handles, and representation tradeoffs.
- `references/style/idioms/index.md` — idiom entrypoint for recurring recommended Zig patterns with snippets.
- `references/style/idioms/generics-and-comptime.md` — generics and comptime patterns.
- `references/style/idioms/narrow-capability-interfaces.md` — narrow helper signatures and capability-based APIs.
- `references/style/idioms/static-vs-runtime-dispatch.md` — dispatch tradeoffs.
- `references/style/idioms/compile-time-implementation-selection.md` — compile-time selection patterns.
- `references/style/idioms/non-allocating-core-with-allocating-convenience.md` — layered APIs with explicit allocation.
- `references/style/idioms/ownership-signaling-in-api-names.md` — naming and docs that make ownership obvious.
- `references/style/idioms/errdefer-during-partial-construction.md` — rollback patterns during fallible construction.
- `references/style/idioms/managed-vs-unmanaged-types.md` — when to split managed and unmanaged forms.
- `references/style/idioms/common-mistakes.md` — common abstraction and API-shape mistakes.
- `references/style/review-checklist.md` — style/review checklist.

### Snippets and example lookup
- `references/snippets.md` — snippet library layout, vendored upstream examples, search workflow, and validation scripts.

## Maintenance rule

If you want to improve this skill, prefer one of these changes:
- add a new reference file,
- expand an existing reference file,
- reorganize the directory map above,
- add a short pointer here to a new reference.

Do not put long-form Zig guidance directly in `SKILL.md`.
