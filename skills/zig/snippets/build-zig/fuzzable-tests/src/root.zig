const std = @import("std");

pub fn stableInvariant(input: []const u8) !void {
    var list: std.ArrayList(u8) = .empty;
    defer list.deinit(std.testing.allocator);
    try list.appendSlice(std.testing.allocator, input);
    try std.testing.expectEqualSlices(u8, input, list.items);
}

test "ordinary unit test" {
    try stableInvariant("hello");
}

fn fuzzOne(context: void, smith: *std.testing.Smith) !void {
    _ = context;

    const len = smith.valueRangeAtMost(u8, 0, 16);
    var buf: [16]u8 = undefined;
    smith.bytes(buf[0..len]);
    try stableInvariant(buf[0..len]);
}

test "fuzz invariant" {
    try std.testing.fuzz({}, fuzzOne, .{});
}
