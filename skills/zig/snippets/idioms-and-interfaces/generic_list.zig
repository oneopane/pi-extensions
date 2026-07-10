const std = @import("std");

fn List(comptime T: type) type {
    return struct {
        items: []T,
        len: usize = 0,

        const Self = @This();

        fn append(self: *Self, value: T) !void {
            if (self.len >= self.items.len) return error.NoSpaceLeft;
            self.items[self.len] = value;
            self.len += 1;
        }
    };
}

test "generic data structure uses comptime type parameter" {
    var buffer: [4]i32 = undefined;
    var list = List(i32){ .items = &buffer };

    try list.append(10);
    try list.append(20);

    try std.testing.expectEqual(@as(usize, 2), list.len);
    try std.testing.expectEqual(@as(i32, 20), list.items[1]);
}
