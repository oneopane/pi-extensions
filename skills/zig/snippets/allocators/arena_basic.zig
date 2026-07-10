const std = @import("std");

test "ArenaAllocator batches allocations under one lifetime" {
    var arena = std.heap.ArenaAllocator.init(std.testing.allocator);
    defer arena.deinit();

    const allocator = arena.allocator();
    const numbers = try allocator.alloc(u32, 3);
    numbers[0] = 1;
    numbers[1] = 2;
    numbers[2] = 3;

    try std.testing.expectEqual(@as(u32, 6), numbers[0] + numbers[1] + numbers[2]);
}
