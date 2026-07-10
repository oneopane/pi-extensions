# Data-oriented design

This file covers scale-driven data-layout tradeoffs after the simpler defaults in `../style/data.md` are no longer sufficient. It distills practical lessons from Andrew Kelley-style data-oriented guidance and aligns them with current Zig facilities such as `std.MultiArrayList` and bit sets.

## Core idea

When you have many instances of the same kind of thing in memory, representation matters.

The first question is not "which abstraction pattern is fashionable?" but:

- how many of these are there?
- which fields are hot?
- which fields are rare or cold?
- how large is each element?
- how much pointer chasing, padding, or cache-missing are we paying for?

## Prefer smaller, denser hot data

### Use indexes or handles instead of pointers when appropriate

Good fit when:
- objects live in dense arrays or lists
- relocation is acceptable
- you want smaller records and less pointer chasing

Be careful to preserve type safety and invalid-handle behavior.

### Store booleans out of band when there are many items

For dense flags, a bit set or separate status array can be better than putting one bool into every hot struct.

### Use `std.MultiArrayList` for struct-of-arrays layouts

Current stdlib documents `MultiArrayList` as saving memory when structs have padding and improving cache usage when only some fields are needed. It is a strong fit when you have many records and often touch only one or two fields at a time.

### Store sparse or rare data out of band

Good options:
- side tables keyed by handle/index
- separate arrays for rare states
- distinct collections for common categories

### Compute cheap metadata lazily

If a value is cheap to recompute and expensive to store across many records, consider recomputing it instead of memoizing it everywhere.

Examples:
- line/column style metadata
- derived sizes or offsets
- simple classification flags already implied by another representation

## Do not over-apply it

These tricks are most useful when:
- the data set is large
- the code is hot
- memory footprint affects cache behavior or total RAM

If there are only a few objects, or the path is cold, keep the simpler representation.
