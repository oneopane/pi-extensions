const std = @import("std");

fn max(comptime T: type, a: T, b: T) T {
    return if (a > b) a else b;
}

test "compile-time generic helper works for ints and floats" {
    try std.testing.expectEqual(@as(u64, 8), max(u64, 3, 8));
    try std.testing.expectEqual(@as(f32, 2.5), max(f32, 2.5, 1.0));
}
