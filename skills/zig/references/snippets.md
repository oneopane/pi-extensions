# Zig skill snippets

This skill maintains its own local snippet library under `snippets/`.

Use the local snippet library when you need:

- a small, working Zig example to adapt quickly
- a reference for current `std.Io` patterns without loading large docs
- version-specific examples that should stay with the skill
- a way to validate important examples with `zig test`

## Layout

- `snippets/io/` — skill-native examples for modern `std.Io` and related patterns
- `snippets/allocators/` — allocator choice and ownership examples
- `snippets/testing/` — unit-testing, tmp-dir, OOM-path, and fuzzing examples
- `snippets/design/` — zero-allocation API shapes, handles, hot/cold splitting, compact encodings, side tables, and data-oriented layout examples
- `snippets/idioms-and-interfaces/` — generics, narrow helper signatures, and dispatch examples
- `snippets/build-zig/` — small buildable package examples with their own validation commands, including a fuzzable test package
- `snippets/upstream/computerbread/` — selected snippets copied from `ComputerBread/znippets`; some remain exact vendored copies, while others are maintained locally when upstream code drifts from the current Zig toolchain

Do not dump the entire upstream repo into the skill. Keep only snippets the skill actually relies on.

## Working rules

1. Search local `snippets/` before inventing a new example from scratch.
2. Prefer skill-native snippets for topics this skill explains deeply.
3. Vendor only selected upstream snippets that are genuinely useful.
4. Keep version-specific snippets with version suffixes such as `-v0.15.2.zig`.
5. Validate standalone snippets with `scripts/validate-skill-snippets.sh`.
6. Validate buildable package snippets with `scripts/validate-build-snippets.sh`.
7. Use `scripts/validate-zig-skill.sh` to run both validators together.
8. Refresh vendored upstream snippets with `scripts/refresh-znippets.sh` instead of hand-copying when possible.

## Scripts

- `scripts/search-snippets.sh <query>` — search file paths and contents in the local snippet library
- `scripts/validate-skill-snippets.sh` — run `zig test` on current-version-compatible standalone snippets
- `scripts/validate-build-snippets.sh` — validate buildable package examples under `snippets/build-zig/`
- `scripts/validate-zig-skill.sh` — run both validators together
- `scripts/refresh-znippets.sh` — refresh selected vendored snippets from `ComputerBread/znippets`

## Versioned snippets

Versioned files such as `std.ArrayList-v0.15.2.zig` are intentionally kept for older APIs.

The validator skips version-locked snippets when the current `zig version` does not match the file suffix.

## Upstream source

Selected vendored snippets come from:

- `https://github.com/ComputerBread/znippets`

That repo is useful because it stores Zig snippets and tests them across multiple Zig versions. In this skill, we use it as a source of curated examples, not as a whole embedded corpus.
