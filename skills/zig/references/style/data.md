# Data style

This file covers data-shape defaults: how to start simple, what denser tools exist, and the basic conditions under which they may be worth considering. For deeper scale-driven representation analysis, continue to `../tradeoffs/data-oriented-design.md` and related tradeoff docs.

## Strong defaults

- Start with plain structs, slices, and ordinary containers.
- Keep representation tricks tied to a clear benefit.
- Use denser layouts only when scale, locality, memory pressure, or access patterns justify them.

## Plain first

Public and ordinary library code should usually start with straightforward structs, slices, and standard containers. Prefer the simplest representation that makes ownership and invariants easy to understand.

## When denser layouts are worth it

Reach for denser representations when you can point to a real pressure such as:

- many instances in memory at once
- measurable memory pressure
- cache miss or locality issues
- hot/cold field separation
- bounded dense membership sets

## Common denser tools

### `std.MultiArrayList`

Use when you have many records with the same shape and only some fields are hot, or when padding and field locality matter.

### Bit sets

Use when you need dense membership over a bounded integer domain.

### Compact handles or indexes

Use when representation size and locality matter more than direct pointers. Do not introduce handle-based representations into ordinary code without a concrete reason.

## ABI and binary boundaries

`packed struct` and fixed-width enums are often about external layout compatibility, not everyday Zig style. Use them when the boundary requires it, not because they look lower-level.

## Avoid overfitting to compiler-internal patterns

Do not cargo-cult dense compiler/stdlib internal representations into normal library code unless your code has the same scale and performance pressures.

## Quick examples

### Plain first

```zig
const Entry = struct {
    key: []const u8,
    value: u64,
    last_seen_ns: u64,
};
```

### Dense membership

```zig
var seen = std.StaticBitSet(256).initEmpty();
seen.set(@intCast(byte));
```

## Review questions

- Are we starting from the simplest representation that communicates ownership and invariants clearly?
- Is a denser layout justified by concrete scale or access-pattern needs?
- Are we borrowing an internal stdlib/compiler trick without the same pressure?
- If readability is being traded away, is the reason written down?
