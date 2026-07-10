const std = @import("std");

test "tmpDir creates isolated filesystem state" {
    var tmp = std.testing.tmpDir(.{});
    defer tmp.cleanup();

    const file = try tmp.dir.createFile(std.testing.io, "note.txt", .{});
    defer file.close(std.testing.io);
    try file.writeStreamingAll(std.testing.io, "hi");

    const bytes = try tmp.dir.readFileAlloc(std.testing.io, "note.txt", std.testing.allocator, .limited(8));
    defer std.testing.allocator.free(bytes);

    try std.testing.expectEqualStrings("hi", bytes);
}
