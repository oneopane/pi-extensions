# Build diagnostics

## Useful flags

### Build summary

```bash
zig build --summary all
```

Use this when the agent needs richer build-step output.

### Time report

```bash
zig build --time-report
```

This forces a full rebuild and provides detailed information about Zig compilation time. It also implies the web UI.

### Resource controls

```bash
zig build -j4
zig build --maxrss 2000000000
zig build --skip-oom-steps
```

These are useful when build concurrency or memory pressure matters.

## Practical guidance

- use normal build/test commands first
- add `--summary all` when build graph behavior is unclear
- add `--time-report` when performance is the problem
- use resource flags only when the environment or failure mode calls for them
