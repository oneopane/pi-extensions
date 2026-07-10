const std = @import("std");

fn printUsage(w: *std.Io.Writer) !void {
    try w.writeAll("usage: demo\n");
}

test "helpers can accept *std.Io.Writer" {
    var allocating = std.Io.Writer.Allocating.init(std.testing.allocator);
    errdefer allocating.deinit();

    try printUsage(&allocating.writer);

    const out = try allocating.toOwnedSlice();
    defer std.testing.allocator.free(out);

    try std.testing.expectEqualStrings("usage: demo\n", out);
}
