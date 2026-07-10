# Common mistakes

## Overusing `anytype`

If the contract matters, spell it out.

## Teaching old APIs as defaults

Prefer current `std.Io`, current `std.Build`, and current allocator naming over older examples.

## Passing giant context objects

If a helper only needs an allocator or a writer, pass that directly.

## Premature runtime dispatch

If there is only one implementation today, start concrete. Add abstraction after a real second use case appears.

## Unclear ownership

If a function returns allocated memory, make caller ownership explicit.

## Hiding lifetimes behind convenience helpers

Especially with arenas and borrowed slices, convenience should not make lifetime rules harder to see.

## Cargo-culting internal representations

Do not copy compiler or stdlib internal density tricks into ordinary library code unless you have the same scale or hot-path pressure.
