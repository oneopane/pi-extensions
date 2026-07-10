# Fast feedback

## Default command ladder

Prefer the smallest command that exercises the code you changed.

### Single file or focused snippet

```bash
zig test path/to/file.zig
```

### Package unit tests

```bash
zig build test
```

### Repeated local edit/test loop

```bash
zig build test --watch
```

### Repeated run loop for an executable

```bash
zig build run --watch -- arg1 arg2
```

### Hardening parser-like logic

```bash
zig build test --fuzz=1K
```

## Guidance for agents

- start as small as possible
- prefer `zig test` for standalone examples
- move to `zig build test` only when module wiring or package integration matters
- use `--watch` for iterative local loops, not one-shot CI-style verification
- use bounded fuzz runs before unbounded fuzz sessions
