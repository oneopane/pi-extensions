const std = @import("std");

const Monster = struct {
    hp: u16,
    x: u32,
    y: u32,
};

test "flags can live out of band using a bit set" {
    const monsters = [_]Monster{
        .{ .hp = 10, .x = 1, .y = 1 },
        .{ .hp = 0, .x = 2, .y = 2 },
        .{ .hp = 8, .x = 3, .y = 3 },
        .{ .hp = 0, .x = 4, .y = 4 },
    };
    _ = monsters;

    var alive = std.StaticBitSet(4).initEmpty();
    alive.set(0);
    alive.set(2);

    try std.testing.expect(alive.isSet(0));
    try std.testing.expect(!alive.isSet(1));
    try std.testing.expectEqual(@as(usize, 2), alive.count());
}
