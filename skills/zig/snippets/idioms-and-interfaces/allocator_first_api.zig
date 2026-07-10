const std = @import("std");

fn joinWithColon(allocator: std.mem.Allocator, lhs: []const u8, rhs: []const u8) ![]u8 {
    return std.fmt.allocPrint(allocator, "{s}:{s}", .{ lhs, rhs });
}

test "allocator-first API keeps ownership explicit" {
    const out = try joinWithColon(std.testing.allocator, "zig", "skill");
    defer std.testing.allocator.free(out);

    try std.testing.expectEqualStrings("zig:skill", out);
}
