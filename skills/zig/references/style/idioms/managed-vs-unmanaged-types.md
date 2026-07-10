# Managed vs unmanaged types

## What this idiom is

Provide a managed type when carrying an allocator improves ergonomics, and add an unmanaged companion only when the saved allocator field or tighter caller control actually matters.

## Use it when

- many instances make per-instance allocator storage meaningful
- callers need tighter control over lifetime and allocation strategy
- the managed wrapper is useful, but not always the right tradeoff

## Do not use it when

- the split adds complexity without practical benefit
- the type is simple enough that one ownership model is clearly sufficient

## Why it works well

- gives callers a convenience layer and a lower-level control layer
- avoids forcing allocator storage into every use case
- mirrors a common stdlib split where scale justifies it

## Canonical shape

A managed type usually stores the allocator and forwards to an unmanaged core.

## Example snippets

```zig
const Buffer = struct {
    allocator: std.mem.Allocator,
    inner: BufferUnmanaged,

    pub fn deinit(self: *Buffer) void {
        self.inner.deinit(self.allocator);
    }
};
```

## Common mistakes

- creating an unmanaged companion before there is a real need
- making the naming or ownership split unclear
- forcing callers to learn two APIs when one would do

## Review questions

- does the allocator field meaningfully cost memory or coupling?
- do callers benefit from a lower-level unmanaged form?
- is the split justified by real pressure rather than symmetry?
