# C interop in build.zig

Current `std.Build` examples for C interop center on:

- enabling libc where needed
- adding C source files on the root module
- linking libraries explicitly

## Common pattern

```zig
const exe = b.addExecutable(.{
    .name = "demo",
    .root_module = b.createModule(.{
        .root_source_file = b.path("src/main.zig"),
        .target = target,
        .optimize = optimize,
        .link_libc = true,
    }),
});

exe.root_module.addCSourceFile(.{
    .file = b.path("src/add.c"),
    .flags = &.{"-std=c99"},
});
```

## Guidance

- isolate the smallest possible C boundary
- keep the Zig-facing API explicit and narrow
- prefer one focused build example instead of mixing many C-interop concerns into a single demo
