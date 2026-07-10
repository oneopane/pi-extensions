const std = @import("std");

fn formatLabel(out: []u8, label: []const u8, value: u32) ![]u8 {
    return std.fmt.bufPrint(out, "{s}={d}", .{ label, value });
}

fn writeLabel(writer: *std.Io.Writer, label: []const u8, value: u32) !void {
    try writer.print("{s}={d}", .{ label, value });
}

fn allocLabel(allocator: std.mem.Allocator, label: []const u8, value: u32) ![]u8 {
    return std.fmt.allocPrint(allocator, "{s}={d}", .{ label, value });
}

test "buffer, writer, and alloc variants can coexist with the non-allocating core preferred" {
    var buf: [32]u8 = undefined;
    const slice = try formatLabel(&buf, "hp", 42);
    try std.testing.expectEqualStrings("hp=42", slice);

    var out_buf: [32]u8 = undefined;
    var writer: std.Io.Writer = .fixed(&out_buf);
    try writeLabel(&writer, "hp", 42);
    try std.testing.expectEqualStrings("hp=42", writer.buffered());

    const owned = try allocLabel(std.testing.allocator, "hp", 42);
    defer std.testing.allocator.free(owned);
    try std.testing.expectEqualStrings("hp=42", owned);
}
