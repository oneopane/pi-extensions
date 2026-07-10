# Compile-time implementation selection

## What this idiom is

Choose a type, module, backend, constant, or declaration from a closed comptime-known set, then export one unified alias for the rest of the code to use.

## Use it when

- the implementation set is closed and known at compile time
- the choice comes from target, build configuration, or feature flags
- callers should not need to care which implementation was selected

## Do not use it when

- configuration is loaded at runtime from env vars, files, user input, or the network
- the selected implementations do not actually share the expected API shape

## Why it works well

- no runtime dispatch cost
- dead-code elimination for unselected paths
- one public name for the rest of the code
- straightforward type checking of the chosen implementation

## Canonical shapes

```zig
pub const Pty = switch (builtin.os.tag) {
    .windows => WindowsPty,
    else => PosixPty,
};
```

```zig
pub const Backend = switch (build_options.backend) {
    .memory => MemoryBackend,
    .sqlite => SqliteBackend,
};
```

## Example snippets

```zig
const builtin = @import("builtin");

pub const Keymap = switch (builtin.os.tag) {
    .macos => @import("input/KeymapDarwin.zig"),
    else => @import("input/KeymapNoop.zig"),
};
```

## Common mistakes

- turning a real runtime choice into fake comptime configuration
- selecting implementations that do not present the same expected surface
- creating multiple public names when one alias would keep callers simpler

## Review questions

- is the selector truly known at compile time?
- is the implementation set small and closed?
- would one exported alias simplify the rest of the code?
