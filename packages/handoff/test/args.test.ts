import { describe, expect, test } from "bun:test";
import { parseDirectVariantArgs, parseHandoffArgs } from "../args";

function expectParsed(result: ReturnType<typeof parseHandoffArgs>) {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

describe("parseHandoffArgs", () => {
  test("defaults to implementation with draft/edit", () => {
    const parsed = expectParsed(parseHandoffArgs("implement the next phase"));
    expect(parsed.variantId).toBe("implementation");
    expect(parsed.variantExplicit).toBe(false);
    expect(parsed.goal).toBe("implement the next phase");
    expect(parsed.delivery).toBe("draft");
    expect(parsed.edit).toBe(true);
  });

  test("detects variant aliases on generic command", () => {
    const parsed = expectParsed(parseHandoffArgs("debug reproduce the crash"));
    expect(parsed.variantId).toBe("debug");
    expect(parsed.variantExplicit).toBe(true);
    expect(parsed.goal).toBe("reproduce the crash");
  });

  test("supports explicit variant flag", () => {
    const parsed = expectParsed(parseHandoffArgs("--variant rfc design the storage layer"));
    expect(parsed.variantId).toBe("rfc");
    expect(parsed.variantExplicit).toBe(true);
    expect(parsed.goal).toBe("design the storage layer");
  });

  test("supports send/no-edit flags", () => {
    const parsed = expectParsed(parseHandoffArgs("review --send --no-edit inspect this diff"));
    expect(parsed.variantId).toBe("review");
    expect(parsed.delivery).toBe("send");
    expect(parsed.edit).toBe(false);
    expect(parsed.goal).toBe("inspect this diff");
  });

  test("send defaults to no edit unless edit is explicit", () => {
    const parsed = expectParsed(parseHandoffArgs("--send test add regression coverage"));
    expect(parsed.delivery).toBe("send");
    expect(parsed.edit).toBe(false);

    const edited = expectParsed(parseHandoffArgs("--send --edit test add regression coverage"));
    expect(edited.delivery).toBe("send");
    expect(edited.edit).toBe(true);
  });

  test("direct variant command does not reinterpret first goal token as variant", () => {
    const result = parseDirectVariantArgs("debug this implementation path", "implementation");
    const parsed = expectParsed(result);
    expect(parsed.variantId).toBe("implementation");
    expect(parsed.variantExplicit).toBe(true);
    expect(parsed.goal).toBe("debug this implementation path");
  });

  test("rejects unknown flags and variants", () => {
    expect(parseHandoffArgs("--wat now").ok).toBe(false);
    expect(parseHandoffArgs("--variant nope now").ok).toBe(false);
  });
});
