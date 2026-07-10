const std = @import("std");

fn makeGreeting(allocator: std.mem.Allocator, name: []const u8) ![]u8 {
    return std.fmt.allocPrint(allocator, "hello {s}", .{name});
}

test "allocator-first helper returns owned memory to caller" {
    const out = try makeGreeting(std.testing.allocator, "zig");
    defer std.testing.allocator.free(out);

    try std.testing.expectEqualStrings("hello zig", out);
}
