# Surface style

This file covers what Zig code looks and feels like to read: naming, comments, documentation, tests as readable surface, and the general posture of choosing clarity over needless cleverness.

## Core posture

Before copying any lower-level pattern, keep the high-level goals in view:

- communicate intent precisely
- favor reading code over writing code
- only one obvious way to do things
- reduce the amount one must remember
- memory is a resource
- resource allocation may fail; resource deallocation must succeed

These goals explain why Zig and the stdlib repeatedly prefer explicit naming, visible ownership, and simple shapes over speculative abstraction.

## Naming

### Strong defaults

- Use `TitleCase` for types and type-returning factory functions.
- Use `camelCase` for ordinary functions and methods.
- Use `snake_case` for fields, locals, constants, module namespaces, and directory names.
- Prefer short, specific names over filler names such as `Manager`, `Context`, `State`, `Data`, `Value`, `utils`, or `misc`.
- Name things from their fully-qualified namespace, not in isolation.
- Do not use underscore prefixes to fake privacy or specialness.
- Name generic parameters by role.
- Keep error names concise and user-facing.

### Situational defaults

- Preserve external platform or ABI names when Zig-local renaming would hide the real contract.
- Test names should usually read like behaviors, but tiny units can remain short when they are obvious.

## Comments and documentation

- Use file-level `//!` comments for module purpose.
- Use item-level `///` comments for public contracts.
- Comments should explain invariants, ownership, limits, and why the code is shaped this way.
- Prefer comments that reduce reader uncertainty over comments that restate syntax.
- Keep related APIs discoverable with local cross-references such as `See also` when useful.

## Readability defaults

- Prefer obvious code over generalized abstraction unless the abstraction already earns its keep.
- Keep control flow visible.
- Avoid hiding ownership or lifetimes behind convenience.
- Let names and local structure carry the explanation before adding more machinery.
- Optimize for reader memory load: the reader should not need to remember hidden rules to understand the code.

## Tests as surface area

- Tests should read like behaviors or invariants.
- Small units can keep inline tests.
- Use larger dedicated test files only when that improves readability.

## Quick examples

### Good naming

```zig
const json = @import("json");

pub const Value = union(enum) {
    null,
    bool: bool,
    number: f64,
};
```

### Avoid redundant naming

```zig
// avoid
pub const JsonValue = union(enum) { ... };
```

### Good docs

```zig
//! Parse and format helpers for the wire protocol.

/// Caller owns the returned slice and must free it with `allocator.free`.
pub fn allocEncode(allocator: std.mem.Allocator, msg: Message) ![]u8 {
    // ...
}
```

## Review questions

- Does the name still make sense when fully qualified?
- Does the code communicate intent precisely?
- Do comments explain contracts and invariants instead of narrating syntax?
- Would a reader need to remember hidden context to understand this code?
