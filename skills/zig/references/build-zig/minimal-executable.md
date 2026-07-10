# Minimal executable

The current baseline pattern is:

1. get target and optimize options from `std.Build`
2. create an executable with `b.addExecutable`
3. define the root module with `b.createModule`
4. call `b.installArtifact(exe)`

## Minimal shape

```zig
pub fn build(b: *std.Build) void {
    const target = b.standardTargetOptions(.{});
    const optimize = b.standardOptimizeOption(.{});

    const exe = b.addExecutable(.{
        .name = "app",
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/main.zig"),
            .target = target,
            .optimize = optimize,
        }),
    });

    b.installArtifact(exe);
}
```

## Use this as the default teaching pattern

Avoid older build examples that do not use current `std.Build` APIs.
