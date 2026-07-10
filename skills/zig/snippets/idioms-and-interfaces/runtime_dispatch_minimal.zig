const std = @import("std");

const Formatter = struct {
    ctx: *const anyopaque,
    formatFn: *const fn (*const anyopaque, *std.Io.Writer) anyerror!void,

    fn format(self: Formatter, writer: *std.Io.Writer) !void {
        try self.formatFn(self.ctx, writer);
    }
};

const Point = struct {
    x: i32,
    y: i32,
};

fn formatPoint(ctx: *const anyopaque, writer: *std.Io.Writer) !void {
    const point: *const Point = @ptrCast(@alignCast(ctx));
    try writer.print("({d}, {d})", .{ point.x, point.y });
}

test "runtime dispatch can be done with a small function-pointer interface" {
    var allocating = std.Io.Writer.Allocating.init(std.testing.allocator);
    defer allocating.deinit();

    const point = Point{ .x = 3, .y = 4 };
    const formatter = Formatter{
        .ctx = &point,
        .formatFn = formatPoint,
    };

    try formatter.format(&allocating.writer);

    const out = try allocating.toOwnedSlice();
    defer std.testing.allocator.free(out);

    try std.testing.expectEqualStrings("(3, 4)", out);
}
