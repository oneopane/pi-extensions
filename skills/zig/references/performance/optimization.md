# Performance & Optimization

Use this when a Zig program is too slow, too bursty, or too allocation-heavy and you need a disciplined path from suspicion to verified improvement.

## Start with a bottleneck model, not a code edit

TigerBeetle's style guide is unusually explicit here: do back-of-the-envelope sketches for **network, disk, memory, and CPU**, think in both **bandwidth** and **latency**, and optimize the slowest resource first after accounting for how often it is used (`docs/TIGER_STYLE.md`).

That is broadly applicable to Zig systems work.

Before touching code, write down:

- what the user-visible slowdown is
- whether the bottleneck is likely CPU, memory, allocation, storage, networking, or queueing
- the expected scale: items/sec, bytes/sec, p99 latency, peak RSS, startup cost, steady-state cost
- what you expect to get faster if your theory is right

If you cannot say what resource is probably saturated, you are not ready to optimize.

## Practical optimization loop

### 1. Measure coarsely first

Start with the cheapest instrumentation that can falsify your guess:

- a `std.time.Timer`
- a tiny helper like TigerBeetle's `src/stdx/debug.zig:timeit()`
- one counter for item count or bytes processed
- one span around the whole stage you suspect

TigerBeetle's `timeit()` helper is intentionally simple: print elapsed time, optionally only when a threshold is exceeded, and optionally dump a backtrace when a path is unexpectedly slow. That is a good pattern for temporary Zig profiling code.

### 2. Add structured tracing when the coarse timer is not enough

TigerBeetle's `src/trace.zig` emits JSON spans compatible with:

- Perfetto
- Spall
- Chrome tracing

It also enforces start/stop pairing with runtime assertions.

For general Zig work, the transferable pattern is:

- add explicit spans around pipeline stages or hot subsystems
- keep event names low-cardinality and meaningful
- make tracing cheap to disable
- verify pairing/invariants so the trace itself stays trustworthy

If your workload is asynchronous or multi-stage, tracing usually explains more than a single benchmark number.

### 3. Isolate the hot path with a microbenchmark

Once a trace or timer identifies a suspect stage, extract the tight work into a repeatable benchmark.

TigerBeetle does this repeatedly:

- `src/lsm/binary_search_benchmark.zig` isolates a search path
- `src/lsm/k_way_merge_benchmark.zig` isolates merge cost
- `src/vsr/checksum_benchmark.zig` isolates checksum throughput

That is the right move when a system benchmark says "somewhere in this stage is slow" and you need a faster edit/measure loop.

### 4. Change one factor at a time

When optimizing, separate these classes of changes:

- algorithmic change
- data-layout change
- batching/queueing change
- allocation change
- compiler/build-mode change
- instrumentation change

Do not bundle all of them into one benchmark run or you will not know what helped.

### 5. Re-measure at the system level

A microbenchmark win is only provisional.

Always go back to the workload benchmark, trace, or production-like load test and confirm that:

- the original bottleneck moved in the expected direction
- no worse bottleneck appeared elsewhere
- correctness/validation paths still pass
- latency distribution did not regress while throughput improved

TigerBeetle's separation between microbenchmarks and `tigerbeetle benchmark` is a good model for this two-level loop.

## Optimization practices worth copying from TigerBeetle

### Batch work to amortize fixed costs

TigerBeetle's public performance docs and style guide repeatedly emphasize batching:

- batches amortize replication and I/O cost
- control plane and data plane should be separated where possible
- the CPU should get large predictable chunks of work rather than many tiny zig-zagging tasks

For Zig code generally, batching often wins when you are paying repeated fixed costs for:

- syscalls
- lock acquisition
- allocator calls
- cache-unfriendly dispatch
- small writes or packet sends

If the system is latency-sensitive, measure both batch-size benefits and tail-latency damage.

### Keep hot loops explicit

TigerBeetle recommends extracting hot loops into standalone functions with primitive arguments instead of forcing the compiler to reason through a large `self` object (`docs/TIGER_STYLE.md`).

That is excellent Zig advice. In hot paths, prefer:

- narrow parameters
- explicit slices/buffers
- precomputed constants
- simple control flow
- no incidental formatting/logging/allocation

This also makes the loop easier to benchmark independently.

### Preserve invariants with assertions instead of removing them blindly

TigerBeetle treats assertions as central to system design, not as optional decoration. It also ties extra verification to build configuration (`build.zig` uses a preferred `ReleaseSafe` mode and a `config_verify` option).

Transferable rule:

- debug and design with assertions on
- benchmark `ReleaseSafe` first for a realistic safe baseline
- compare `ReleaseFast` only when you intentionally want the fastest build variant
- do not delete checks just to get a prettier benchmark before you know they matter

When a check is suspected to be expensive, isolate and measure it.

### Reduce steady-state allocation pressure

TigerBeetle strongly prefers static allocation after startup and warns against dynamic allocation in steady-state hot paths (`docs/TIGER_STYLE.md`, `docs/concepts/performance.md`).

General Zig version:

- keep allocations out of the inner loop when practical
- preallocate reusable buffers
- favor caller-provided storage for hot APIs
- treat allocator traffic as a measurable cost, not background noise

You do not need to adopt TigerBeetle's full static-allocation discipline to benefit from this.

### Use cache-friendly layouts and explicit size/alignment constraints

TigerBeetle's microbenchmark and cache code show recurring patterns:

- aligned benchmark inputs (`src/vsr/checksum_benchmark.zig`)
- cache-aware scenario design (`src/lsm/binary_search_benchmark.zig` distinguishes in-cache vs out-of-cache)
- compile-time assertions about size, power-of-two structure, and packing (`src/lsm/set_associative_cache.zig`)
- compact metadata and specialization for key/hash operations (`src/lsm/cache_map.zig`, `src/lsm/set_associative_cache.zig`)

These are good triggers for Zig performance work:

- check `@sizeOf`, `@alignOf`, and padding
- separate hot and cold fields
- avoid pointer chasing when dense arrays or handles will do
- validate layout assumptions with comptime assertions
- benchmark both cache-hot and cache-cold cases when data size matters

### Put limits on loops and queues

TigerBeetle explicitly says to put a limit on everything, partly for fail-fast correctness and partly to prevent tail-latency spikes (`docs/TIGER_STYLE.md`).

That is useful performance advice too. Unbounded loops, retries, or queues often become p99 problems long before they become average-throughput problems.

## Profiling toolbox for Zig projects

Use these tools at different resolutions:

### Cheap local timing

- `std.time.Timer`
- one-off elapsed-time print helpers
- threshold-based slow-path logging

TigerBeetle example: `src/stdx/debug.zig`

### Binary-level repetition and comparison

- `hyperfine ./zig-out/bin/my-bench`

Good for comparing branches, flags, or binary variants.

### CPU counters and samples

- `perf stat ./zig-out/bin/my-bench`
- `perf record ./zig-out/bin/my-bench`
- `perf report`

TigerBeetle's benchmark harness explicitly points people to `perf` for this layer.

### Timeline tracing

- emit JSON spans
- open them in Perfetto / Spall / Chrome tracing

TigerBeetle example: `src/trace.zig`

### Metrics / counters

TigerBeetle's trace system aggregates metrics and timings and emits them via StatsD (`src/trace.zig`, `src/trace/statsd.zig`).

The reusable lesson is not "use StatsD specifically" but:

- aggregate metrics before shipping them
- keep metric labels low-cardinality
- do not let observability failures kill the main process
- reset or roll up counters deliberately so you know what a number means

## Build-mode guidance

A practical default for Zig performance work:

1. **Debug** to get fast iteration and stronger bug discovery
2. **ReleaseSafe** to get meaningful benchmark numbers with safety checks still present
3. **ReleaseFast** only for explicit top-speed comparison or production-equivalent measurement

TigerBeetle follows this shape:

- preferred optimize mode in `build.zig` is `ReleaseSafe`
- benchmark code warns when it is not built in a release mode
- extra verification can be enabled separately

This is a good discipline for most Zig projects because it separates:

- correctness debugging
- safe performance measurement
- final speed-at-all-costs comparison

## TigerBeetle-specific caveats

These ideas transfer well, but some details are product-specific:

- TigerBeetle is intentionally single-threaded in important execution paths; do not copy that as a blanket rule for every Zig system.
- `io_uring`, replication, AOF recovery, cache flags, and the trace/statsd CLI are TigerBeetle-specific environment details.
- The "static allocation after startup" rule is stricter than what many general Zig projects need. Use it as a prompt to examine hot-path allocation, not as dogma.

## Evidence worth consulting directly

- `docs/TIGER_STYLE.md` — performance philosophy, batching, assertions, hot-loop guidance
- `docs/concepts/performance.md` — interface-level and batching-oriented performance model
- `src/stdx/debug.zig` — minimal ad-hoc timer/profiling helper
- `src/trace.zig` — structured tracing and aggregated metrics flow
- `src/trace/statsd.zig` — bounded/non-fatal metric emission strategy
- `build.zig` — optimize-mode and verification defaults
- `src/lsm/cache_map.zig` and `src/lsm/set_associative_cache.zig` — cache-sensitive data-structure implementation patterns
