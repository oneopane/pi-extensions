const std = @import("std");

test "DebugAllocator provides a general debug-friendly allocator" {
    var debug_allocator: std.heap.DebugAllocator(.{}) = .init;
    defer _ = debug_allocator.deinit();

    const allocator = debug_allocator.allocator();
    const bytes = try allocator.alloc(u8, 5);
    defer allocator.free(bytes);

    @memcpy(bytes, "hello");
    try std.testing.expectEqualStrings("hello", bytes);
}
