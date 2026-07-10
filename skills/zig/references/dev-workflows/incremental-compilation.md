# Incremental compilation

Zig currently exposes:

```bash
-fincremental
-fno-incremental
```

for build/test workflows.

## Important caveat

Current Zig warns that `-fincremental` is unsupported by the LLVM backend and that crashes or miscompilations are likely.

That means this skill should treat incremental compilation as:
- a local development optimization
- opt-in
- something to verify on the current toolchain and backend before depending on it

## Recommended agent behavior

- do not blindly add `-fincremental` to every command
- prefer ordinary `zig test` or `zig build test` first
- consider `-fincremental` only for repeated local loops when the project/toolchain is known to behave well
- do not rely on it for CI, release validation, or final correctness checks

## Practical usage

Try it in local loops such as:

```bash
zig build test --watch -fincremental
```

But if warnings, instability, or backend-specific issues appear, drop back to non-incremental commands.

## Debug features

Zig also exposes `--debug-incremental`, but it requires `-fincremental` and is for debugging the compiler's incremental machinery, not a normal application workflow.
