const std = @import("std");

const HatState = struct {
    hat_id: u32,
};

test "rare data can live in a side table keyed by handle" {
    var hats = std.AutoHashMap(u32, HatState).init(std.testing.allocator);
    defer hats.deinit();

    try hats.put(7, .{ .hat_id = 1001 });
    try hats.put(42, .{ .hat_id = 2002 });

    try std.testing.expect(hats.get(1) == null);
    try std.testing.expectEqual(@as(u32, 1001), hats.get(7).?.hat_id);
}
