# Large union representations

A tagged union is often the right first design. It keeps intent obvious.

But when you have a very large number of variant values in memory, a single large tagged union can become expensive because every element pays for the largest payload shape.

## Keep the simple form by default

Prefer a normal tagged union when:
- the population is small
- the path is not hot
- clarity matters more than density
- you do not yet know the actual distribution of variants

## Consider a denser representation when scale justifies it

Current Zig internals show a different pattern for dense IR or syntax data:
- a dense tag stream or multi-array list for the hot/common fields
- compact indexes such as `u32` or `enum(u32)` into side arrays
- `extra_data` arrays for payloads that not every element needs
- packed flags for small per-node metadata

This is the family of ideas behind representations such as AST/ZIR-style tag + common fields + extra arrays.

## Practical strategy

1. identify the fields common to almost every variant
2. keep those in the hot record
3. move rare payloads into side arrays
4. let the tag or encoding carry part of the state
5. provide accessor helpers so call sites do not decode the layout manually everywhere

## Good use cases

- syntax trees or IR nodes
- large event streams
- entity records with many optional variant payloads
- high-volume compiler or tooling data

## Warning

Do not jump straight to encoded layouts without evidence. They are worth it when representation cost dominates, not when there are only a few values.
