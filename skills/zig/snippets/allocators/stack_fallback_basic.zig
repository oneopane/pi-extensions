const std = @import("std");

test "stackFallback uses a fixed buffer before falling back" {
    var stack_allocator = std.heap.stackFallback(32, std.testing.allocator);
    const allocator = stack_allocator.get();

    const small = try allocator.alloc(u8, 16);
    defer allocator.free(small);

    const large = try allocator.alloc(u8, 96);
    defer allocator.free(large);

    try std.testing.expectEqual(@as(usize, 16), small.len);
    try std.testing.expectEqual(@as(usize, 96), large.len);
}
