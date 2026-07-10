const std = @import("std");

fn buildBuffers(allocator: std.mem.Allocator, len: usize) !void {
    const first = try allocator.alloc(u8, len);
    defer allocator.free(first);

    const second = try allocator.alloc(u8, len);
    defer allocator.free(second);

    try std.testing.expectEqual(@as(usize, len), first.len);
    try std.testing.expectEqual(@as(usize, len), second.len);
}

test "checkAllAllocationFailures exercises OOM cleanup" {
    try std.testing.checkAllAllocationFailures(std.testing.allocator, buildBuffers, .{8});
}
