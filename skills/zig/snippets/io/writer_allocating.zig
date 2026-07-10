const std = @import("std");

fn renderGreeting(gpa: std.mem.Allocator) ![]u8 {
    var allocating = std.Io.Writer.Allocating.init(gpa);
    errdefer allocating.deinit();

    try allocating.writer.print("hello {s}\n", .{"zig"});
    return try allocating.toOwnedSlice();
}

test "Writer.Allocating builds an owned slice" {
    const out = try renderGreeting(std.testing.allocator);
    defer std.testing.allocator.free(out);

    try std.testing.expectEqualStrings("hello zig\n", out);
}
