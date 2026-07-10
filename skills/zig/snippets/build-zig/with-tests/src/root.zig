pub fn twice(x: u32) u32 {
    return x * 2;
}

test "twice doubles its input" {
    try @import("std").testing.expectEqual(@as(u32, 8), twice(4));
}
