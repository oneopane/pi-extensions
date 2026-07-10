# Style review checklist

Use this as a quick review pass after reading the relevant files in `references/style/`.

## Surface

- are types `TitleCase`, ordinary functions/methods `camelCase`, and fields/locals/modules `snake_case`?
- is the name still good when fully qualified?
- did we avoid filler names like `Manager`, `Context`, `State`, `Data`, `Value`, `utils`, or `misc`?
- do comments explain contracts, invariants, ownership, limits, or rationale rather than restating syntax?
- do tests read like behaviors or invariants?

## API and ownership

- does the API accept the narrowest capability it actually needs?
- is there a non-allocating or externally-owned core when that would be natural?
- if it allocates, is the allocator explicit?
- do names and docs clearly say who owns returned memory and how it is cleaned up?
- are stateful operations methods, and stateless helpers or factories free functions?

## Errors

- is the error set precise instead of defaulting to `anyerror`?
- are lower-level errors translated into the API's own vocabulary where needed?
- is `errdefer` used for rollback during partial construction?
- are failure-side ownership and limits documented?
- are error paths covered with `expectError` or equivalent tests?

## Organization

- is the public module root small and easy to scan?
- are helpers private unless they truly belong in the public surface?
- would a subdirectory or focused file split improve navigability?
- are tests placed where they improve readability rather than hurt it?

## Data

- are we starting from plain structs, slices, and ordinary containers before using denser layouts?
- is `MultiArrayList`, a bit set, or an unmanaged variant justified by scale or access patterns?
- are we avoiding compiler-internal encoding tricks unless there is a real measured need?
- if readability is traded away, is the reason explicit?

## Idioms

- are we following an existing idiom where one already fits?
- if we deviated from a common idiom, is the reason clear?
- are we introducing abstraction or dispatch earlier than needed?

## Final smell test

- does this code communicate intent precisely?
- does it reduce the amount one must remember?
- is any extra complexity paying for itself?
