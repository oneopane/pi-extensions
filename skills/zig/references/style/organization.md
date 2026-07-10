# Organization style

This file covers how to lay out Zig modules, roots, helper files, and tests.

## Strong defaults

- Use a small public root file that re-exports focused submodules.
- Let subsystems grow into their own directories once the surface gets large.
- Keep helpers private unless they are part of the intended public surface.
- Prefer conventions over framework magic for entrypoints and layout.
- Make public and private layering explicit when the build/module API distinguishes them.

## Module roots

A good root file is easy to scan and mostly answers:

- what is public?
- what are the main submodules?
- what are the core entry types or helpers?

Do not turn the root into the only implementation file once the subsystem has grown beyond easy scanning.

## Subdirectories and focused files

Split by subsystem or concept when that improves discoverability. A directory with one small entrypoint and several focused files is often easier to navigate than one large mixed file.

## Public vs private helpers

Default to private helpers. Export helpers only when they are genuinely part of the public surface or expected reuse boundary.

## Tests

- Keep tests inline for small, local behaviors.
- Move tests into dedicated files or directories when vectors, fixtures, or breadth would otherwise overwhelm the implementation file.

## Build and module exposure

If your build setup distinguishes public from private modules, keep that distinction visible in naming and organization.

## Quick examples

### Small public root

```zig
//! Public entrypoint for the parser.

pub const Parser = @import("parser/Parser.zig");
pub const Token = @import("parser/Token.zig").Token;

test {
    _ = Parser;
}
```

### Directory growth

```text
src/
  parser.zig
  parser/
    Parser.zig
    Token.zig
    Lexer.zig
    grammar.zig
```

## Review questions

- Is the public root small and easy to scan?
- Are helpers private unless they belong in the public surface?
- Would a subdirectory make this subsystem easier to navigate?
- Are tests placed where they improve readability rather than hurt it?
