# API tradeoffs

This file covers deeper API and abstraction tradeoffs for cases where the default style guidance is not enough.

Read `../style/api.md` first for the baseline defaults. Read the idiom docs in `../style/idioms/` for canonical recurring patterns. Read this file when you need to choose among competing API families or abstraction layers and the simpler answer is no longer obviously correct.

## Common decision axes

When comparing API shapes, ask:

- is output naturally streamed, buffered, in-place, borrowed, or owned?
- is allocation part of the core contract or only convenience?
- is the implementation choice known at compile time or runtime?
- is the set of variants closed or open-ended?
- are we optimizing for internal clarity, public ergonomics, performance, or extensibility?
- is the added abstraction justified by current pressure or only speculative reuse?

## Allocation-family tradeoffs

### Buffer-based

Good when:
- size is bounded or can be estimated well
- the caller can manage storage
- avoiding allocation matters

Costs:
- caller must size or retry
- less ergonomic for unknown-size output

### Writer-based

Good when:
- output is naturally streamed
- output may be large or incremental
- a single writer-based core can support multiple destinations

Costs:
- less convenient for callers who just want owned bytes
- may require adapter setup for simple cases

### In-place mutation

Good when:
- there is already mutable caller-owned state
- mutation matches the real model of the operation

Costs:
- can make ownership and aliasing constraints more subtle
- can be harder to compose if the operation also needs reporting/output

### Borrowed return

Good when:
- the data already exists in stable storage
- the lifetime is simple and obvious

Costs:
- easy to misuse when lifetime is not obvious
- can become brittle if storage strategy changes later

### Allocating return

Good when:
- the operation naturally produces owned data
- caller ergonomics matter more than low-level flexibility
- a lower-level non-allocating core would be artificial

Costs:
- forces allocation into every call
- can hide scalability problems when used by default internally

## Escalation posture

Start from the defaults in `../style/api.md`: prefer the simplest non-allocating or externally-owned shape that still feels natural, and add allocating convenience layers only when they are thin and clearly helpful. Use this file to evaluate when that default posture should bend because of ergonomics, runtime variability, extensibility, or scale.

See also:
- `../style/api.md`
- `../style/idioms/non-allocating-core-with-allocating-convenience.md`
- `../style/idioms/narrow-capability-interfaces.md`

## Dispatch and abstraction tradeoffs

### Concrete or comptime-based designs

Prefer when:
- the implementation set is closed
- inlining and simplicity matter
- the abstraction is mostly internal
- target/build-option selection is known at compile time

### Tagged unions

Prefer when:
- runtime choice exists but the set of variants is closed
- callers benefit from inspecting the active variant directly

### Runtime dispatch or type erasure

Prefer when:
- implementations are selected at runtime
- heterogeneous implementations must be stored together
- plugin, callback, or boundary constraints require indirection
- the interface genuinely simplifies the surrounding design

### Common failure mode

Do not introduce runtime dispatch or type erasure just to avoid writing a small generic helper or concrete implementation first.

See also:
- `../style/idioms/static-vs-runtime-dispatch.md`
- `../style/idioms/compile-time-implementation-selection.md`

## Managed vs unmanaged as architecture tradeoff

A managed/unmanaged split is justified when:
- many instances make allocator storage meaningful
- callers need tighter control than the managed form provides
- the split clearly improves either ergonomics or cost

It is not justified when it only adds symmetry or forces two APIs onto callers with no real payoff.

See also:
- `../style/idioms/managed-vs-unmanaged-types.md`

## Escalation questions

- Is the default style guidance insufficient for a clear reason?
- Does the complexity buy measurable performance, memory, or architectural flexibility?
- Is the choice driven by present constraints rather than hypothetical future reuse?
- Will a maintainer understand why this abstraction or API family was chosen?
