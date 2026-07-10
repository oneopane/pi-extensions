# Zig idioms

This directory collects recurring Zig patterns we often want to use. Each idiom file explains what the pattern is, when to use it, when not to use it, why it works, and shows canonical snippets. If the real question is whether a pattern's complexity is justified at all, continue to `../../tradeoffs/index.md`.

## Read this section when you need to...

- write a generic type or helper: read `generics-and-comptime.md`
- choose narrow helper signatures: read `narrow-capability-interfaces.md`
- decide between static and runtime dispatch: read `static-vs-runtime-dispatch.md`
- choose a type, module, backend, or declaration from a closed comptime-known set: read `compile-time-implementation-selection.md`
- layer a non-allocating core with an allocating convenience wrapper: read `non-allocating-core-with-allocating-convenience.md`
- make ownership visible in names and docs: read `ownership-signaling-in-api-names.md`
- structure partial construction cleanup with `errdefer`: read `errdefer-during-partial-construction.md`
- decide whether a managed/unmanaged split is warranted: read `managed-vs-unmanaged-types.md`
- avoid recurring abstraction and API-shape mistakes: read `common-mistakes.md`
