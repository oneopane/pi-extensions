// Vendored from ComputerBread/znippets
// Upstream: https://github.com/ComputerBread/znippets
// Source: snippets/std.ArrayList-v0.15.2.zig
// Synced commit: f6c5f830bac045abd85a91261457e517da6ff428
// Refresh with: scripts/refresh-znippets.sh

const std = @import("std");
const gpa = std.testing.allocator;

test {
    var list: std.ArrayList(u8) = .empty;
    defer list.deinit(gpa);

    try list.append(gpa, 'H');
    try list.append(gpa, 'e');
    try list.append(gpa, 'l');
    try list.append(gpa, 'l');
    try list.append(gpa, 'o');
    try list.appendSlice(gpa, " World!");

    try std.testing.expectEqualStrings(list.items, "Hello World!");
}
