import { describe, expect, test } from "bun:test";
import { commandParts, nonFlags, parseTargetRef, value } from "../src/commands/args";

describe("command args", () => {
  test("handles quoted strings and escapes", () => {
    expect(commandParts('note "hello world" --topic a\\ b')).toEqual(["note", "hello world", "--topic", "a b"]);
  });

  test("reads flags with space or equals forms", () => {
    const args = commandParts('--domain pam --topic=design text');
    expect(value(args, "domain")).toBe("pam");
    expect(value(args, "topic")).toBe("design");
    expect(nonFlags(args)).toEqual(["text"]);
  });

  test("parses target refs", () => {
    expect(parseTargetRef("run:abc")).toEqual({ type: "run", id: "abc" });
    expect(() => parseTargetRef("bad")).toThrow(/Invalid target/);
  });
});
