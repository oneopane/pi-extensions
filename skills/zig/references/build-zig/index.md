# Zig build.zig

This section covers modern `std.Build` patterns for current Zig.

## Read this section when you need to...

- start a minimal executable package: read `minimal-executable.md`
- wire run and test steps: read `run-and-test-steps.md`
- understand `createModule` vs `addModule`: read `modules-and-imports.md`
- add C sources or libc integration: read `c-interop.md`

## Current patterns to prefer

- `pub fn build(b: *std.Build) void`
- `b.standardTargetOptions(.{})`
- `b.standardOptimizeOption(.{})`
- `b.addExecutable(.{ ... })`
- `b.createModule(.{ ... })`
- `b.installArtifact(...)`
- `b.addRunArtifact(...)`
- `b.addTest(...)`
