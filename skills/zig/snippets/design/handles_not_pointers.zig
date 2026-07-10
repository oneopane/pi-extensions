const std = @import("std");

const NodeId = enum(u32) {
    none = std.math.maxInt(u32),
    _,
};

const Node = struct {
    value: u8,
    next: NodeId = .none,
};

test "indexes can act as handles inside dense storage" {
    var nodes: std.ArrayList(Node) = .empty;
    defer nodes.deinit(std.testing.allocator);

    try nodes.append(std.testing.allocator, .{ .value = 10 });
    try nodes.append(std.testing.allocator, .{ .value = 20 });

    nodes.items[0].next = @enumFromInt(1);
    const next_id = nodes.items[0].next;

    try std.testing.expect(next_id != .none);
    try std.testing.expectEqual(@as(u8, 20), nodes.items[@intFromEnum(next_id)].value);
}
