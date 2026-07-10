# Generics and comptime

## What this idiom is

Use explicit compile-time parameters when a function or type is genuinely generic and should be specialized at compile time.

## Use it when

- the function or type is generic over a type
- the return type depends on the chosen type
- specialization at compile time is part of the design

## Do not use it when

- a concrete type would be clearer
- the generic parameter does not actually buy anything
- `anytype` is being used to hide an unclear contract

## Why it works well

- keeps the contract explicit
- makes specialization obvious
- avoids turning simple code into fake-generic code

## Canonical shapes

```zig
fn List(comptime T: type) type { ... }
fn max(comptime T: type, a: T, b: T) T { ... }
```

Use `anytype` only when inference is a real ergonomic win and the contract remains clear.

## Example snippets

```zig
fn max(comptime T: type, a: T, b: T) T {
    return if (a > b) a else b;
}
```

```zig
fn printDebug(value: anytype) void {
    std.debug.print("{}\n", .{value});
}
```

## Common mistakes

- introducing a generic parameter before there is a real need
- overusing `anytype`
- choosing a generic API where a concrete helper would be easier to read

## Review questions

- does this generic parameter need to exist?
- would a concrete type be clearer?
- is `anytype` improving ergonomics or hiding the contract?
