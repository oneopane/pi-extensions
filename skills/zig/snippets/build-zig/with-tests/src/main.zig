const std = @import("std");
const app = @import("app");

pub fn main(init: std.process.Init) !void {
    var writer = std.Io.File.stdout().writer(init.io, &.{});
    try writer.interface.print("{d}\n", .{app.twice(21)});
}

test "main module can import app" {
    try std.testing.expectEqual(@as(u32, 6), app.twice(3));
}
