# Run and test steps

Current official-style build scripts commonly separate:

- compilation (`addExecutable`, `addTest`)
- run steps (`addRunArtifact`)
- top-level step wiring (`b.step(...).dependOn(...)`)

## Run pattern

```zig
const run_step = b.step("run", "Run the app");
const run_cmd = b.addRunArtifact(exe);
run_step.dependOn(&run_cmd.step);
run_cmd.step.dependOn(b.getInstallStep());
if (b.args) |args| run_cmd.addArgs(args);
```

## Test pattern

Use `b.addTest` to create test executables, then `b.addRunArtifact` to run them.

Good pattern:
- one test executable for a library or module root
- one test executable for the main executable root when needed
- one top-level `test` step that depends on both run steps

## Guidance

- keep run wiring explicit
- keep tests in a dedicated top-level `test` step
- do not hide step dependencies in overly clever helper layers too early
