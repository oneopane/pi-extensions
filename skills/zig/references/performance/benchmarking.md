# Benchmarking

Use this when you need repeatable numbers, not just a rough stopwatch reading.

## What TigerBeetle does that is worth copying

TigerBeetle separates benchmarking into two layers:

- a workload benchmark entrypoint (`src/tigerbeetle/benchmark_driver.zig`) that sets up the environment, starts or reuses a cluster, forwards trace/statsd/cache flags, and prints contextual outputs such as RSS and data-file size
- smaller benchmark tests (`src/testing/bench.zig`, `src/lsm/*_benchmark.zig`, `src/vsr/checksum_benchmark.zig`) for relative comparisons of tight algorithms and data structures

A few concrete patterns are especially transferable to general Zig work:

- **Benchmark optimized builds only.** TigerBeetle's main workload benchmark warns unless it is built in `ReleaseSafe` or `ReleaseFast` (`src/tigerbeetle/benchmark_load.zig`).
- **Keep a smoke path and a real benchmark path.** `src/testing/bench.zig` runs small, fast inputs during ordinary test runs to prevent bitrot, while a dedicated benchmark mode uses larger canonical inputs and prints results.
- **Favor relative comparisons over pretending one machine gives universal truth.** TigerBeetle's microbenchmark harness explicitly lists relative/manual benchmarking as a goal and absolute/continuous benchmarking as non-goals (`src/testing/bench.zig`).
- **Print a checksum or hash of the work performed.** TigerBeetle's harness reports a hash so the compiler cannot optimize the work away and so semantic drift is visible during refactors (`src/testing/bench.zig`, `src/vsr/checksum_benchmark.zig`).
- **Measure both throughput and latency distribution for workload benches.** `src/tigerbeetle/benchmark_load.zig` reports transfer rate plus percentile latency histograms rather than a single average.

## Practical workflow

### 1. Decide what kind of benchmark you need

Use a **microbenchmark** when comparing:

- alternative algorithms
- data-structure layouts
- checksum/hash/search/merge implementations
- allocation strategies inside a tight loop

Use a **workload benchmark** when the result depends on:

- batching
- I/O
- network or IPC
- queueing behavior
- end-to-end latency and throughput under concurrency
- interaction between several subsystems

TigerBeetle uses both: `src/lsm/binary_search_benchmark.zig` isolates a search hot path, while `src/tigerbeetle/benchmark_driver.zig` + `src/tigerbeetle/benchmark_load.zig` exercise the whole request path.

### 2. Make the benchmark runnable in normal development

TigerBeetle's `src/testing/bench.zig` is a good model:

- keep benchmark code under `test "benchmark: ..."` or another clearly named entrypoint
- use **small smoke inputs** for everyday `zig test` runs
- use **larger benchmark defaults** only in explicit benchmark mode
- allow a few parameters to be overridden without editing code

That pattern keeps the harness exercised even when nobody is actively benchmarking.

For a standalone Zig file, a minimal workflow is:

```bash
# smoke / correctness-oriented run
zig test path/to/bench.zig

# optimized benchmark run
zig test path/to/bench.zig -O ReleaseSafe

# max-speed comparison run when you explicitly want it
zig test path/to/bench.zig -O ReleaseFast
```

If your repo already exposes benchmark-specific build steps, prefer those. TigerBeetle's documented workload entrypoint is:

```bash
./zig/zig build -Drelease run -- benchmark
```

See `docs/internals/HACKING.md`.

### 3. Freeze the things that would otherwise add noise

For trustworthy comparisons:

- use a **fixed seed** in benchmark mode
- keep dataset shape and batch sizes explicit
- separate setup from the timed region
- avoid timing logging, formatting, or result validation work unless that work is part of the product path
- record build mode, machine, CPU governor/power mode, dataset size, and any important OS/storage details

TigerBeetle fixes the PRNG seed in benchmark mode (`src/testing/bench.zig`) and stages its workload explicitly in `src/tigerbeetle/benchmark_load.zig`:

1. create accounts
2. create transfers
3. query account transfers
4. optional lookup/validation passes

That is a strong pattern for Zig services in general: warm up, then measure the target phases, and label the phases clearly.

### 4. Time the hot work, not the scaffolding

TigerBeetle's microbenchmarks consistently wrap only the relevant inner loop with `bench.start()` / `bench.stop()` and then normalize by operation count:

- `src/lsm/binary_search_benchmark.zig` records wall time per search
- `src/lsm/k_way_merge_benchmark.zig` records cost per merged element
- `src/lsm/segmented_array_benchmark.zig` reports ns per query
- `src/vsr/checksum_benchmark.zig` reports time for a whole aligned blob

For your own Zig benchmark:

- time the repeated operation
- divide by operation count when that makes the result easier to compare
- keep output concise
- print one or two metrics you will actually use

### 5. Validate semantics while benchmarking

Do not trust a faster result if the work changed.

TigerBeetle's benchmark harness prints a run hash/checksum for exactly this reason. Copy that habit for any optimized loop, especially if you are testing:

- `inline` changes
- bounds-check changes
- SIMD/vectorization experiments
- data-layout rewrites
- allocator substitutions
- manual buffering

A benchmark that omits semantic validation is easy to "win" accidentally.

### 6. Use external tools on the built benchmark binary

TigerBeetle's harness explicitly recommends compiling an individual benchmark and then using the resulting binary with tools such as:

- `perf`
- `hyperfine`
- `poop`

Use that same split in Zig projects generally:

1. build the benchmarkable binary in an optimized mode
2. run it repeatedly under an external tool
3. compare before/after branches or binaries in the same environment

Examples:

```bash
hyperfine './zig-out/bin/my-bench'
perf stat ./zig-out/bin/my-bench
perf record ./zig-out/bin/my-bench
```

Treat `hyperfine` as a repetition/comparison tool and `perf` as a hardware-counter/profile tool.

## Interpreting results

### Prefer comparisons over isolated numbers

TigerBeetle's microbenchmark harness is explicit: it is for relative/manual checks, not authoritative absolute benchmarking.

Good interpretations:

- "layout B is 18% faster than layout A on this workload"
- "ReleaseFast improves ns/op by 6%, but only after removing an allocation from the hot path"
- "p99 improved, but throughput regressed once validation was re-enabled"

Weaker interpretations:

- "this function takes 12ns everywhere"
- "one benchmark on my laptop proves the optimization is universally good"

### Report the metric that matches the problem

Use:

- **ns/op** or **cycles/op** for tight CPU loops
- **bytes/sec** or **items/sec** for throughput pipelines
- **p50/p95/p99/p100** or histogram buckets for latency-sensitive systems
- **RSS / allocation count / artifact size** when memory or output growth matters

TigerBeetle's workload benchmark reports both throughput and percentile latency, and its driver prints RSS and data-file size after the run. That is a good reminder that performance is not just CPU time.

### Investigate warnings before trusting the numbers

TigerBeetle's workload benchmark warns when results may be distorted, for example when:

- the build is not `ReleaseSafe` or `ReleaseFast`
- direct I/O is disabled
- extra verification assertions are enabled

Generic Zig rule: if the benchmark tells you instrumentation, debug mode, allocator checks, or validation paths are active, fix that first or explicitly record that you measured a safety-heavy configuration.

## TigerBeetle-specific caveats

These are useful patterns, but not universal defaults:

- `./zig/zig build -Drelease run -- benchmark` is TigerBeetle's repo-specific entrypoint, not a general Zig convention.
- `src/tigerbeetle/benchmark_driver.zig` intentionally keeps the data file in the current filesystem rather than a temp directory because filesystem choice materially affects the result. Apply that idea only when storage behavior is actually part of what you are measuring.
- `--trace`, `--statsd`, cache flags, and the cluster/bootstrap behavior are TigerBeetle-specific CLI surface area, but the broader principle is reusable: keep environment setup separate from timed work and make instrumentation opt-in.

## Evidence worth consulting directly

- `docs/internals/HACKING.md` — documented benchmark command
- `src/testing/bench.zig` — smoke-vs-benchmark harness, checksum reporting, external-tool workflow
- `src/tigerbeetle/benchmark_driver.zig` — environment orchestration and benchmark context outputs
- `src/tigerbeetle/benchmark_load.zig` — staged workload plus throughput/percentile reporting
- `src/lsm/binary_search_benchmark.zig` — normalized microbenchmark for a search hot path
- `src/vsr/checksum_benchmark.zig` — aligned low-level checksum microbenchmark
