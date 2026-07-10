# Moved: Zig `std.Io` backends, wrappers, and adapters

This content has been migrated.

Read:
- `model.md` for the backend model, including the fact that `std.Io.Evented` is conditionally available and aliases `Uring`, `Kqueue`, or `Dispatch` only on supported fiber/OS combinations
- `streams.md` for wrappers, adapters, and in-memory readers/writers
- `resources.md` plus `resources/files-and-dirs.md` and `resources/networking.md` for resource wrappers
