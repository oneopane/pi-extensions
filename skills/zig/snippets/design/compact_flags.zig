const std = @import("std");

const Flags = packed struct(u8) {
    alive: bool,
    visible: bool,
    poisoned: bool,
    stunned: bool,
    _: u4 = 0,
};

test "packed flags can keep dense local state compact" {
    const flags = Flags{
        .alive = true,
        .visible = false,
        .poisoned = true,
        .stunned = false,
    };

    try std.testing.expectEqual(@as(usize, 1), @sizeOf(Flags));
    try std.testing.expect(flags.alive);
    try std.testing.expect(!flags.visible);
    try std.testing.expect(flags.poisoned);
    try std.testing.expect(!flags.stunned);
}
