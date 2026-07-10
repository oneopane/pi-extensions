# Zig tradeoffs

This section covers deeper implementation tradeoffs for cases where the style defaults are not enough. Use these docs when the question is not just what the default should be, but whether scale, performance, architecture, or abstraction pressure justifies a more complex choice.

## Read this section when you need to...

- choose among competing API families such as buffer-based, writer-based, in-place, allocating, concrete, generic, or runtime-dispatched designs: read `api.md`
- make dense data structures smaller and more cache-friendly at meaningful scale: read `data-oriented-design.md`
- split hot and cold data or code paths: read `hot-and-cold-splitting.md`
- choose compact handles, flags, or special encodings when representation cost matters: read `compact-encodings.md`
- rethink large tagged-union populations into denser layouts when scale justifies it: read `large-union-representations.md`
- review whether extra abstraction or representation complexity is justified before implementation or refactoring: read `architecture-review-checklist.md`
- align names, ownership, basic API shape, and ordinary implementation defaults with current conventions first: read `../style/index.md`

Tradeoff docs should compare meaningful alternatives and explain when the simpler default is still the right answer. They should not restate the full baseline guidance already covered in `../style/`.
