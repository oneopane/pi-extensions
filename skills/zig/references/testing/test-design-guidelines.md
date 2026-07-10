# Test design guidelines

## Optimize for determinism

Good Zig tests are usually:
- local
- explicit
- deterministic
- small enough to understand in one screen

## Preferred structure

1. create inputs
2. call one helper or one API
3. assert results
4. clean up with `defer`

## Keep helpers capability-oriented

If a helper needs allocation, give it an allocator.
If it needs output, give it a writer.
If it needs a directory, give it a `std.fs.Dir` or similar narrow handle.

## Avoid

- hidden shared mutable state
- tests that rely on real project files when a temp dir is enough
- giant test bodies that mix setup, behavior, and many unrelated assertions
- success-only testing for allocation-heavy code

## Nice pairing

A strong pattern is:
- one normal success-path test
- one `checkAllAllocationFailures` test for the same helper
