const std = @import("std");

test "Reader.fixed can parse newline-delimited records" {
    var reader: std.Io.Reader = .fixed("alpha\nbeta\n");

    const first = try reader.takeDelimiterExclusive('\n');
    reader.toss(1);
    try std.testing.expectEqualStrings("alpha", first);

    const second = try reader.takeDelimiterExclusive('\n');
    reader.toss(1);
    try std.testing.expectEqualStrings("beta", second);
}
