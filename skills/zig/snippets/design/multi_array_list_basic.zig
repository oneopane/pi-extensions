const std = @import("std");

const Monster = struct {
    x: u32,
    y: u32,
    hp: u16,
    kind: u8,
};

test "MultiArrayList stores fields separately for dense data" {
    var list: std.MultiArrayList(Monster) = .empty;
    defer list.deinit(std.testing.allocator);

    try list.append(std.testing.allocator, .{ .x = 1, .y = 2, .hp = 10, .kind = 1 });
    try list.append(std.testing.allocator, .{ .x = 3, .y = 4, .hp = 20, .kind = 2 });

    try std.testing.expectEqualSlices(u32, &[_]u32{ 1, 3 }, list.items(.x));
    try std.testing.expectEqualSlices(u16, &[_]u16{ 10, 20 }, list.items(.hp));
    try std.testing.expectEqual(@as(u8, 2), list.items(.kind)[1]);
}
