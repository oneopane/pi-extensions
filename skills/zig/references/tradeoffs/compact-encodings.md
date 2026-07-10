# Compact encodings

Compact encodings are useful when you have many values in memory and the representation cost matters.

## Common tools

### Small indexes and handles

Current Zig internals often use `u32` indexes and `enum(u32)` wrappers for references into side arrays.

Use this when:
- counts are bounded well below 64-bit ranges
- values point into dense arrays
- you want a smaller and more explicit representation than raw pointers

### Packed flags

Use `packed struct` for tightly grouped flags when representation size matters and you control the in-memory layout.

Good fit:
- compact local metadata
- bitfield-style flags in dense structures

Less compelling fit:
- ordinary business logic where a plain struct is clearer and size does not matter

### Bit sets

For many booleans across many entities, prefer bit sets over one bool per record when density matters.

Useful stdlib options:
- `std.StaticBitSet(...)`
- `std.DynamicBitSet`

### Common-case special encodings

Current stdlib uses special encodings for common cases. For example, `std.zig.ErrorBundle` uses both arrays empty to mean "no errors", avoiding heap allocation in the common case.

This is a good pattern when:
- the common case is very frequent
- the special encoding is easy to explain
- helper functions can hide the decoding details cleanly

## Guidance

- choose compact encodings only when they buy enough at scale
- keep decode logic centralized in helper functions
- document the sentinel or special-case representation clearly
- prefer explicit handles over untyped integers when possible
