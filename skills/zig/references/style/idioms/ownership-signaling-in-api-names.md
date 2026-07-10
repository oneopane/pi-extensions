# Ownership signaling in API names

## What this idiom is

Use API names and doc comments that make ownership transfer, borrowing, and cleanup obligations obvious.

## Use it when

- an API returns allocated memory
- an API takes ownership of caller-provided memory
- an API converts between borrowed and owned forms
- cleanup behavior is not trivially obvious from the type alone

## Do not use it when

- the ownership story is already completely obvious and extra naming would only add noise

## Why it works well

- reduces ambiguity
- makes cleanup obligations easier to spot in review
- aligns names with the actual resource contract

## Canonical shapes

Common ownership-signaling names include:

- `fromOwnedSlice`
- `toOwnedSlice`
- `dupe*`
- `alloc*`
- `moveToUnmanaged`

## Example snippets

```zig
/// Caller owns the returned memory and must free it with `allocator.free`.
pub fn allocEncode(allocator: std.mem.Allocator, msg: Message) ![]u8 {
    // ...
}
```

```zig
pub fn fromOwnedSlice(allocator: std.mem.Allocator, bytes: []u8) Buffer {
    // takes ownership of `bytes`
}
```

## Common mistakes

- returning allocated memory with a name that does not hint at allocation or ownership
- taking ownership without saying so in the API name or docs
- returning borrowed data that looks owned

## Review questions

- can the caller infer who frees what from the name and docs?
- does the name reflect ownership transfer or allocation?
- is borrowed vs owned obvious?
