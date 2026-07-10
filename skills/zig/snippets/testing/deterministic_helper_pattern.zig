const std = @import("std");

fn parseTwoNumbers(allocator: std.mem.Allocator, text: []const u8) ![]u32 {
    var list = std.ArrayList(u32).empty;
    defer list.deinit(allocator);

    var it = std.mem.splitScalar(u8, text, ',');
    while (it.next()) |part| {
        try list.append(allocator, try std.fmt.parseInt(u32, part, 10));
    }

    return try list.toOwnedSlice(allocator);
}

test "deterministic helper is easy to test with explicit allocator and input" {
    const numbers = try parseTwoNumbers(std.testing.allocator, "10,20");
    defer std.testing.allocator.free(numbers);

    try std.testing.expectEqual(@as(usize, 2), numbers.len);
    try std.testing.expectEqual(@as(u32, 10), numbers[0]);
    try std.testing.expectEqual(@as(u32, 20), numbers[1]);
}
