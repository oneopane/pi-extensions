const std = @import("std");

fn parsePositive(value: i32) !u32 {
    if (value < 0) {
        @branchHint(.cold);
        return error.Negative;
    }
    return @intCast(value);
}

test "genuinely rare error path can be marked cold" {
    try std.testing.expectEqual(@as(u32, 3), try parsePositive(3));
    try std.testing.expectError(error.Negative, parsePositive(-1));
}
