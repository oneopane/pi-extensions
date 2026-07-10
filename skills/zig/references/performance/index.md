# Zig benchmarking and performance work

This section covers practical benchmarking, profiling, bottleneck analysis, and optimization workflows for Zig projects. It is informed by TigerBeetle's benchmark harnesses, tracing support, and performance conventions, but the advice is written to transfer to ordinary Zig code.

## Read this section when you need to...

- add or maintain a benchmark harness that stays runnable over time: read `benchmarking.md`
- profile, trace, or optimize a hot path without guessing: read `optimization.md`
- decide whether a result is trustworthy enough to act on: read `benchmarking.md`
- tune data layout, batching, allocation, or instrumentation strategy: read `optimization.md`
