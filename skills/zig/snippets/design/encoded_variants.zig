const std = @import("std");

const ExtraIndex = enum(u32) {
    none = std.math.maxInt(u32),
    _,
};

const MonsterTag = enum(u8) {
    bee_yellow,
    bee_red,
    human_naked,
    human_clothed,
    human_clothed_braces,
};

const HotMonster = struct {
    tag: MonsterTag,
    x: u32,
    y: u32,
    extra: ExtraIndex = .none,
};

const HumanClothes = struct {
    hat: u8,
    shirt: u8,
    pants: u8,
};

fn isHuman(tag: MonsterTag) bool {
    return switch (tag) {
        .human_naked, .human_clothed, .human_clothed_braces => true,
        else => false,
    };
}

test "tags can encode part of the variant while rare payloads live out of line" {
    var extras: std.ArrayList(HumanClothes) = .empty;
    defer extras.deinit(std.testing.allocator);

    const clothes_index: ExtraIndex = @enumFromInt(extras.items.len);
    try extras.append(std.testing.allocator, .{ .hat = 7, .shirt = 8, .pants = 9 });

    const bee = HotMonster{ .tag = .bee_red, .x = 1, .y = 2 };
    const human = HotMonster{ .tag = .human_clothed_braces, .x = 3, .y = 4, .extra = clothes_index };

    try std.testing.expect(!isHuman(bee.tag));
    try std.testing.expect(isHuman(human.tag));
    try std.testing.expectEqual(@as(u8, 7), extras.items[@intFromEnum(human.extra)].hat);
}
