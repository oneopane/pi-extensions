# Zig testing

This section covers current Zig unit-testing patterns, temporary filesystem helpers, and allocation-failure testing.

## Read this section when you need to...

- write or review ordinary tests: read `unit-test-basics.md`
- isolate filesystem state in tests: read `tmpdir-and-filesystem.md`
- exercise `error.OutOfMemory` paths: read `allocation-failure-testing.md`
- add or run fuzz targets: read `fuzzing.md`
- keep tests small and deterministic: read `test-design-guidelines.md`
