# Unit test basics

## Current defaults

- use `test "name" { ... }`
- use `std.testing.expect*` helpers
- use `std.testing.allocator` for ordinary allocation needs
- keep setup local to the test or to a small helper

## Preferred style

- one behavior per test when practical
- clear arrange / act / assert flow
- deterministic inputs and outputs
- `defer` cleanup close to allocation or resource acquisition

## Useful helpers

- `std.testing.expect`
- `std.testing.expectEqual`
- `std.testing.expectEqualStrings`
- `std.testing.expectError`

## When to extract a helper

Extract a helper when:
- the test needs the same setup repeatedly
- the logic under test allocates and should be OOM-tested separately
- the test body becomes hard to scan

When helpers allocate, prefer allocator-first signatures.
