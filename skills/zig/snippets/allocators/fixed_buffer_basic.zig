const std = @import("std");

test "FixedBufferAllocator keeps allocations inside a fixed backing buffer" {
    var backing: [64]u8 = undefined;
    var fba = std.heap.FixedBufferAllocator.init(&backing);
    const allocator = fba.allocator();

    const bytes = try allocator.alloc(u8, 4);
    defer allocator.free(bytes);

    @memcpy(bytes, "zig!");
    try std.testing.expectEqualStrings("zig!", bytes);
}
