const std = @import("std");
const c = @cImport({});

extern fn add(a: c_int, b: c_int) c_int;

pub fn main(init: std.process.Init) !void {
    var buf: [32]u8 = undefined;
    var stdout = std.Io.File.stdout().writer(init.io, &buf);
    defer stdout.flush() catch {};

    try stdout.interface.print("{d}\n", .{add(2, 3)});
}

test "extern C function is available to Zig code" {
    try std.testing.expectEqual(@as(c_int, 5), add(2, 3));
}
