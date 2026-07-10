# Architecture and tradeoff review checklist

Use this checklist when considering whether extra abstraction, denser representation, or more complex API structure is justified.

## API family choice

- should this be buffer-based, writer-based, in-place, borrowed, or allocating?
- is allocation part of the real contract, or only convenience?
- would a thinner lower-level core make the design clearer?
- would that lower-level core be natural, or artificially clever?

## Abstraction and dispatch

- is the implementation choice really runtime-driven?
- is the set of variants closed enough for a concrete, comptime, or tagged-union design?
- are we introducing runtime dispatch, interface structs, or type erasure earlier than needed?
- does the abstraction solve a present problem or only a hypothetical future one?

## Data representation

- how many instances will exist at once?
- is representation size, padding, or pointer chasing material at this scale?
- would `std.MultiArrayList`, handles, side tables, or hot/cold splitting buy enough to justify the complexity?
- is a large tagged union staying simple for good reasons, or is density now worth pursuing?

## Complexity control

- is this complexity justified by real scale, performance, or architectural pressure?
- would the simpler representation or API be better until measurement says otherwise?
- if complexity is added, are the invariants, ownership model, and cleanup paths still easy to explain?

## Final decision test

- are we departing from the style defaults for a concrete reason?
- is the tradeoff documented well enough that a future maintainer will understand it?
- is the extra complexity clearly paying for itself?
