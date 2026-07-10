const std = @import("std");

test "filesystem roundtrip stays inside a temp directory" {
    var tmp = std.testing.tmpDir(.{});
    defer tmp.cleanup();

    try tmp.dir.createDirPath(std.testing.io, "nested");

    const file = try tmp.dir.createFile(std.testing.io, "nested/data.txt", .{});
    defer file.close(std.testing.io);
    try file.writeStreamingAll(std.testing.io, "roundtrip");

    const bytes = try tmp.dir.readFileAlloc(std.testing.io, "nested/data.txt", std.testing.allocator, .limited(32));
    defer std.testing.allocator.free(bytes);

    try std.testing.expectEqualStrings("roundtrip", bytes);
}
