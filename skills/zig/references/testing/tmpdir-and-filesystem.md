# Temp directories and filesystem tests

Current stdlib provides `std.testing.tmpDir(...)`.

The returned `TmpDir` owns:
- a temporary directory handle
- its parent temp directory handle
- the generated subpath

The key pattern is:

```zig
var tmp = std.testing.tmpDir(.{});
defer tmp.cleanup();
```

## Use it when

- a test needs to create files or directories
- the test should not touch real project files
- cleanup must happen even on failure

## Guidelines

- keep all test files under `tmp.dir`
- do not rely on the current working directory when a temp dir handle is already available
- keep filesystem tests narrow: one scenario, one directory tree
- prefer explicit file reads and writes over large hidden setup helpers

## Common mistake

Forgetting `defer tmp.cleanup()`.

That makes failures harder to isolate and leaves junk in `.zig-cache/tmp`.
