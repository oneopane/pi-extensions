const std = @import("std");

const ColdIndex = enum(u32) {
    none = std.math.maxInt(u32),
    _,
};

const HotMonster = struct {
    hp: u16,
    x: u32,
    y: u32,
    cold_index: ColdIndex = .none,
};

const ColdMonster = struct {
    name: []const u8,
    loot_table: u32,
};

test "cold metadata can live out of line behind a compact handle" {
    var hot: std.ArrayList(HotMonster) = .empty;
    defer hot.deinit(std.testing.allocator);

    var cold: std.ArrayList(ColdMonster) = .empty;
    defer cold.deinit(std.testing.allocator);

    try hot.append(std.testing.allocator, .{ .hp = 10, .x = 1, .y = 1 });

    const mage_cold_index: ColdIndex = @enumFromInt(cold.items.len);
    try cold.append(std.testing.allocator, .{ .name = "mage", .loot_table = 7 });
    try hot.append(std.testing.allocator, .{ .hp = 30, .x = 5, .y = 6, .cold_index = mage_cold_index });

    try std.testing.expect(hot.items[0].cold_index == .none);
    try std.testing.expectEqualStrings("mage", cold.items[@intFromEnum(hot.items[1].cold_index)].name);
}
