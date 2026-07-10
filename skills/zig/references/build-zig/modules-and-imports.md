# Modules and imports

## `createModule` vs `addModule`

- use `b.createModule(...)` for a private module used only within the current package
- use `b.addModule(name, ...)` when the module should be exposed to downstream consumers

This distinction appears in current Zig scaffolding and is worth preserving in examples.

## Root module imports

A root module can declare imports explicitly:

```zig
.imports = &.{
    .{ .name = "app", .module = app_module },
},
```

## Practical guidance

- keep the main executable root small
- move reusable logic into `src/root.zig` or another private/public module
- use explicit imports in build.zig instead of relying on mysterious global structure
